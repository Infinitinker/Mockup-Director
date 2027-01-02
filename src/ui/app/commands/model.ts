/**
 * Switching the model of the active project: artwork and parameters carry over to a model that has none yet
 * wherever the slot and parameter ids match (the artwork only while the project stays within the size a project file
 * can hold), and the model's camera is applied.
 */
import type { ModelDefinition, ParamValues } from '../../../core/types/model.ts';
import type { Artwork, ProjectState } from '../../../core/types/project.ts';
import { getModel } from '../../../models/registry.ts';
import { inheritedParams } from '../../../models/params.ts';
import { MAX_PROJECT_SIZE, artworkSize, overProjectLimit } from '../../../project/format.ts';
import type { CommandContext, Commands } from '../../context.ts';
import { notify } from '../../toast.ts';

type ModelChange = 'model' | 'camera' | 'artwork' | 'params';

/**
 * The artwork to carry from the previous model to `model`, when it has none yet: same slot ids mean the same thing
 * (e.g. "DVD case" -> "DVD case with disc"). Assets are shared by reference; the store's GC keeps them alive while any
 * model uses them. Nothing is carried, with a note, when it would make the project too big.
 */
function carriedArtwork(state: ProjectState, model: ModelDefinition): Record<string, Artwork> {
  if (Object.keys(state.artwork[model.id] ?? {}).length > 0) {
    return {};
  }
  const prevArtwork = state.artwork[state.modelId] ?? {};
  const carried: Record<string, Artwork> = {};
  for (const slot of model.slots) {
    const a = prevArtwork[slot.id];
    if (a) {
      carried[slot.id] = a;
    }
  }
  // The project file holds the artwork once for each model, so the carried artwork counts again.
  const size = artworkSize({ ...state.artwork, [model.id]: carried });
  if (Object.keys(carried).length > 0 && size > MAX_PROJECT_SIZE) {
    notify.info(
      `The artwork was not carried over to “${model.name}”`,
      `It would make the project ${overProjectLimit(size)}. Remove artwork from another model, then add it here.`,
    );
    return {};
  }
  return carried;
}

/** The parameters to carry from the previous model to `model`, when it has none set yet. */
function carriedParams(state: ProjectState, model: ModelDefinition): ParamValues {
  if (Object.keys(state.params[model.id] ?? {}).length > 0) {
    return {};
  }
  return inheritedParams(model, state.params[state.modelId] ?? {});
}

/** The model command on the store's active project. */
export function createModelCommands({ store }: Pick<CommandContext, 'store'>): Pick<Commands, 'selectModel'> {
  return {
    selectModel(id) {
      if (id === store.state.modelId) {
        return;
      }
      const model = getModel(id);
      const artwork = carriedArtwork(store.state, model);
      const params = carriedParams(store.state, model);
      const hasArtwork = Object.keys(artwork).length > 0;
      const hasParams = Object.keys(params).length > 0;
      const kinds: ModelChange[] = ['model'];
      if (model.defaultCamera) {
        kinds.push('camera');
      }
      if (hasArtwork) {
        kinds.push('artwork');
      }
      if (hasParams) {
        kinds.push('params');
      }
      store.update(kinds, (s) => {
        s.modelId = model.id;
        if (hasArtwork) {
          s.artwork[model.id] = { ...artwork };
        }
        if (hasParams) {
          s.params[model.id] = { ...params };
        }
        if (model.defaultCamera) {
          s.scene.camera = { ...s.scene.camera, ...model.defaultCamera };
        }
      });
    },
  };
}
