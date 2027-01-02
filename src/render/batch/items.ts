/**
 * The items of a batch render, one per image, for each mode:
 *  - artwork  – many artwork files → one model: every file replaces ONE chosen slot of the current
 *               model; all other slots, params and the scene stay as they are;
 *  - views    – the current project from several camera views (preset views + the current view);
 *  - projects – many *.mdproj files, each with its own model, params, artwork
 *               and scene; rendered with the current render settings or each project's own.
 * Every item renders from a temporary model built with the model's build(), never from the store, and
 * frees its artwork once the stage no longer shows it.
 */
import type * as THREE from 'three';
import type { RenderSettings } from '../../core/types/render.ts';
import type { ModelContext, ParamValues } from '../../core/types/model.ts';
import type { Artwork, ArtworkMap, ProjectState } from '../../core/types/project.ts';
import type { SceneSettings, StageAPI } from '../../core/types/scene.ts';
import { cloneScene } from '../../core/defaults.ts';
import { UserError } from '../../core/errors.ts';
import { disposeArtwork, disposeArtworks, loadArtworkFile } from '../../core/images.ts';
import { getModel } from '../../models/registry.ts';
import { completeParams } from '../../models/params.ts';
import { slotTexture } from '../../models/slots.ts';
import { VIEW_PRESETS } from '../../scene/views.ts';
import { renderImage } from '../image.ts';
import { supportsWebpEncoding } from '../formats.ts';
import { slugify } from '../fileNames.ts';
import type { BatchItem, BatchStage, RenderedItem } from './index.ts';

/** The batch render modes; saved as `mockup-director.ui.batchMode`, so never rename them. */
export type BatchMode = 'artwork' | 'views' | 'projects';

/** What to render: the mode and what the user chose for it. */
export type BatchRequest =
  | { mode: 'artwork'; slotId: string; files: File[] }
  | {
      mode: 'views';
      /** index 0 = current view, 1.. = VIEW_PRESETS[i - 1] */
      views: boolean[];
    }
  | { mode: 'projects'; files: File[]; ownSettings: boolean };

/**
 * Reads a project file for one item, with the warning about what was left out (null when nothing was).
 * The app passes readProjectToRender (src/project/format.ts), which this layer may not import.
 */
export type ProjectReader = (file: File) => Promise<{ state: ProjectState; warning: string | null }>;

/** Build a NEW object tree of a model from explicit params / artwork (never from the store). */
function buildModel(
  modelId: string,
  params: ParamValues | undefined,
  artwork: Record<string, Artwork>,
): THREE.Object3D {
  const model = getModel(modelId);
  const complete = completeParams(model, params);
  const ctx: ModelContext = {
    params: complete,
    hasArtwork: (id) => Boolean(artwork[id]),
    getTexture: (id) => slotTexture(model, complete, artwork, id),
  };
  return model.build(ctx);
}

/** Apply temporary scene settings and render one image exactly like the normal image render. */
async function renderItemImage(stage: StageAPI, settings: RenderSettings, scene: SceneSettings): Promise<RenderedItem> {
  stage.applySettings(scene);
  const s: RenderSettings = { ...settings };
  if (s.format === 'webp' && !supportsWebpEncoding()) {
    s.format = 'png';
  }
  const blob = await renderImage(stage, s, { ...scene.background });
  if (!blob || blob.size === 0) {
    throw new UserError('The rendered image is empty. Render it again, or choose a smaller size.');
  }
  return { blob, format: s.format };
}

/** A file name's extension. */
const EXTENSION = /\.[a-z0-9]{1,5}$/iu;
/** The hyphens that end a slug. */
const TRAILING_HYPHENS = /-+$/u;

/** "My Cover (final).png" → "my-cover-final" (max 60 chars, never empty). */
function slugOf(name: string): string {
  const stem = name.replace(EXTENSION, '');
  return slugify(stem).slice(0, 60).replace(TRAILING_HYPHENS, '') || 'mockup';
}

/**
 * Dispose every artwork of an artwork map that never entered the store: a project read for one batch
 * item. Never call this for maps the store or its history still reference.
 */
function disposeArtworkMap(m: ArtworkMap): void {
  disposeArtworks(Object.values(m).flatMap((slots) => Object.values(slots)));
}

/**
 * The items of a batch, from the project state `s` when the batch starts (its render settings and scene
 * are copied now) and the user's `request`.
 */
export function buildBatchItems(s: ProjectState, request: BatchRequest, readProject: ProjectReader): BatchItem[] {
  const settings: RenderSettings = { ...s.render };
  const scene = cloneScene(s.scene);
  switch (request.mode) {
    case 'artwork': {
      const model = getModel(s.modelId);
      if (!model.slots.some((x) => x.id === request.slotId)) {
        return [];
      }
      const params = completeParams(model, s.params[model.id]);
      // The project's assets stay owned by the store (alive while the dialog blocks the interface).
      const baseArtwork: Record<string, Artwork> = { ...(s.artwork[model.id] ?? {}) };
      const slot = request.slotId;
      return request.files.map((file) => ({
        label: file.name,
        slug: slugOf(file.name),
        async render(r: BatchStage): Promise<RenderedItem> {
          const asset = await loadArtworkFile(file);
          let object: THREE.Object3D;
          try {
            object = buildModel(model.id, params, { ...baseArtwork, [slot]: asset });
          } catch (e) {
            disposeArtwork(asset);
            throw e;
          }
          r.showModel(object, () => disposeArtwork(asset));
          return renderItemImage(r.stage, settings, scene);
        },
      }));
    }
    case 'views': {
      const items: BatchItem[] = [];
      if (request.views[0]) {
        items.push({
          label: 'Current view',
          slug: slugOf('Current view'),
          render: (r) => renderItemImage(r.stage, settings, scene),
        });
      }
      VIEW_PRESETS.forEach((v, i) => {
        if (!request.views[i + 1]) {
          return;
        }
        const { label } = v;
        // Same camera change as the preset-view command (keeps fov, zoom and projection).
        const viewScene: SceneSettings = {
          ...scene,
          camera: { ...scene.camera, yaw: v.yaw, pitch: v.pitch, roll: 0, panX: 0, panY: 0 },
        };
        items.push({ label, slug: slugOf(label), render: (r) => renderItemImage(r.stage, settings, viewScene) });
      });
      return items;
    }
    case 'projects': {
      const { ownSettings } = request;
      return request.files.map((file) => ({
        label: file.name,
        slug: slugOf(file.name),
        async render(r: BatchStage): Promise<RenderedItem> {
          const { state, warning } = await readProject(file);
          let object: THREE.Object3D;
          try {
            object = buildModel(state.modelId, state.params[state.modelId], state.artwork[state.modelId] ?? {});
          } catch (e) {
            disposeArtworkMap(state.artwork);
            throw e;
          }
          r.showModel(object, () => disposeArtworkMap(state.artwork));
          const out = await renderItemImage(r.stage, ownSettings ? state.render : settings, state.scene);
          if (warning) {
            out.warning = warning;
          }
          return out;
        },
      }));
    }
  }
}
