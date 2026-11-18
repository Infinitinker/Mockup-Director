/**
 * Switching the model of the active project: artwork and parameters carry over to a model that has none yet
 * wherever the slot and parameter ids match (the artwork only while the project stays within the size a project file
 * can hold), and the model's camera is applied.
 */
import type { ParamValues } from '../../../core/types/model.ts';
import type { Artwork } from '../../../core/types/project.ts';
import { getModel } from '../../../models/registry.ts';
import { inheritedParams } from '../../../models/params.ts';
import { MAX_PROJECT_SIZE, artworkSize, overProjectLimit } from '../../../project/format.ts';
import type { CommandContext, Commands } from '../../context.ts';
import { notify } from '../../toast.ts';

/** The model command on the store's active project. */
export function createModelCommands({ store }: Pick<CommandContext, 'store'>): Pick<Commands, 'selectModel'> {
  return {
    selectModel(id) {
      if (id === store.state.modelId) {
        return;
      }
      const model = getModel(id);
      const prevId = store.state.modelId;
      // Carry artwork and matching params over to a related model the user has not touched yet
      // (e.g. "DVD case" -> "DVD case with disc"): same slot/param ids mean the same thing.
      // Assets are shared by reference; the store's GC keeps them alive while any model uses them.
      const prevArtwork = store.state.artwork[prevId] ?? {};
      let inheritedArtwork: Record<string, Artwork> = {};
      if (Object.keys(store.state.artwork[model.id] ?? {}).length === 0) {
        for (const slot of model.slots) {
          const a = prevArtwork[slot.id];
          if (a) {
            inheritedArtwork[slot.id] = a;
          }
        }
      }
      // The project file holds the artwork once for each model, so the carried artwork counts again.
      const size = artworkSize({ ...store.state.artwork, [model.id]: inheritedArtwork });
      if (Object.keys(inheritedArtwork).length > 0 && size > MAX_PROJECT_SIZE) {
        inheritedArtwork = {};
        notify.info(
          `The artwork was not carried over to “${model.name}”`,
          `It would make the project ${overProjectLimit(size)}. Remove artwork from another model, then add it here.`,
        );
      }
      const prevParams = store.state.params[prevId] ?? {};
      const inheritParams: ParamValues =
        Object.keys(store.state.params[model.id] ?? {}).length === 0 ? inheritedParams(model, prevParams) : {};
      const kinds: ('model' | 'camera' | 'artwork' | 'params')[] = ['model'];
      if (model.defaultCamera) {
        kinds.push('camera');
      }
      if (Object.keys(inheritedArtwork).length > 0) {
        kinds.push('artwork');
      }
      if (Object.keys(inheritParams).length > 0) {
        kinds.push('params');
      }
      store.update(kinds, (s) => {
        s.modelId = model.id;
        if (Object.keys(inheritedArtwork).length > 0) {
          s.artwork[model.id] = { ...inheritedArtwork };
        }
        if (Object.keys(inheritParams).length > 0) {
          s.params[model.id] = { ...inheritParams };
        }
        if (model.defaultCamera) {
          s.scene.camera = { ...s.scene.camera, ...model.defaultCamera };
        }
      });
    },
  };
}
