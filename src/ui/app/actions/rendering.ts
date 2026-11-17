/**
 * The render actions: an image, the turntable animation (which locks the model while its frames render, and
 * stops when the document is replaced), and the batch render, which gets the stage to itself.
 */
import { DEFAULT_ANIMATION } from '../../../core/defaults';
import { UserError } from '../../../core/errors';
import { renderImage } from '../../../render/image';
import { renderAnimation, type AnimationResult } from '../../../render/animation';
import { isAnimationCanceled } from '../../../render/animation/errors';
import { animationFileFilter, imageFileFilter, supportsWebpEncoding } from '../../../render/formats';
import { animationFileName, suggestFileName } from '../../../render/fileNames';
import type { BatchHost } from '../../../render/batch';
import { saveBlob } from '../../../platform/files';
import { openBatchDialog } from '../../dialogs/batch';
import type { ActionContext, Actions } from '../../context';
import { nextFrame } from '../../dom';
import { errorMessage, logShownError } from '../../errors';
import { notify } from '../../toast';

type RenderActions = Pick<Actions, 'renderImage' | 'renderAnimation' | 'cancelAnimation' | 'openBatchRender'>;

/** The render actions; while a render runs, `renderBusy` is set. */
export function createRenderActions({
  store,
  renderBusy,
  animationProgress,
  preview,
}: Pick<ActionContext, 'store' | 'renderBusy' | 'animationProgress' | 'preview'>): RenderActions {
  const { stage } = preview;
  /** Aborts the running animation render. */
  let animationAbort: AbortController | null = null;

  store.subscribe((e) => {
    // A new / opened / restored document disposes the old document's artwork textures, which the
    // (locked) model of a running animation render still renders – stop the render before its next
    // frame instead of encoding frames with blank artwork.
    if (preview.modelLocked && (e.source === 'project' || e.source === 'document')) animationAbort?.abort();
  });

  /**
   * Exclusive stage access for the batch render (src/render/batch/). The batch never touches the store:
   * it renders temporary models / scene settings, and end() puts the document back on the stage –
   * the exact scene settings and camera from the store plus a normal rebuild of the document's model.
   */
  const batchHost: BatchHost = {
    begin() {
      if (renderBusy.value || preview.batchActive) return false;
      // Make sure the stage shows the latest document before it is frozen.
      preview.rebuild.flush();
      preview.applyScene.flush();
      renderBusy.set(true);
      preview.beginBatch();
      return true;
    },
    end() {
      if (!preview.batchActive) return;
      preview.endBatch();
      renderBusy.set(false);
    },
  };

  return {
    async renderImage() {
      if (renderBusy.value) return;
      renderBusy.set(true);
      try {
        // Make sure the stage shows the latest model/scene, then let the busy state paint.
        preview.rebuild.flush();
        preview.applyScene.flush();
        await nextFrame();
        await nextFrame();
        const s = store.state;
        const settings = { ...s.render };
        if (settings.format === 'webp' && !supportsWebpEncoding()) settings.format = 'png';
        const blob = await renderImage(stage, settings, { ...s.scene.background });
        if (!blob || blob.size === 0)
          throw new UserError('The rendered image is empty. Render it again, or choose a smaller size.');
        const name = suggestFileName(s.modelId, settings.format);
        const saved = await saveBlob(blob, name, [imageFileFilter(settings.format)]);
        if (saved) notify.success('Image rendered', saved);
      } catch (e) {
        logShownError('The image could not be rendered', e);
        notify.error('The image could not be rendered', errorMessage(e));
      } finally {
        renderBusy.set(false);
      }
    },

    async renderAnimation() {
      if (renderBusy.value) return;
      renderBusy.set(true);
      const abort = new AbortController();
      animationAbort = abort;
      animationProgress.set({ phase: 'prepare', done: 0, total: 0 });
      try {
        preview.rebuild.flush();
        preview.applyScene.flush();
        await nextFrame();
        await nextFrame();
        const s = store.state;
        const modelId = s.modelId;
        const settings = { ...(s.render.animation ?? DEFAULT_ANIMATION) };
        preview.lockModel();
        let result: AnimationResult;
        try {
          result = await renderAnimation(stage, settings, {
            background: { ...s.scene.background },
            onProgress: (p) => animationProgress.set(p),
            signal: abort.signal,
          });
        } finally {
          preview.unlockModel();
        }
        animationProgress.set(null);
        const name = animationFileName(modelId, result.format);
        const saved = await saveBlob(result.blob, name, [animationFileFilter(result.format)]);
        if (saved) notify.success('Animation rendered', saved);
      } catch (e) {
        if (isAnimationCanceled(e)) {
          notify.info('Animation rendering canceled');
        } else {
          logShownError('The animation could not be rendered', e);
          notify.error('The animation could not be rendered', errorMessage(e));
        }
      } finally {
        animationAbort = null;
        animationProgress.set(null);
        renderBusy.set(false);
      }
    },

    cancelAnimation() {
      animationAbort?.abort();
    },

    openBatchRender() {
      if (renderBusy.value) {
        notify.warning('Another render is running. Wait for it to finish.');
        return;
      }
      openBatchDialog({ store, stage }, batchHost);
    },
  };
}
