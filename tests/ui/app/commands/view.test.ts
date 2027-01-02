/** Tests the preset views and the reset to the model's camera, each one undo step. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE } from '../../../../src/core/defaults.ts';
import { getModel } from '../../../../src/models/registry.ts';
import { VIEW_PRESETS } from '../../../../src/scene/views.ts';
import { Store, type ChangeEvent } from '../../../../src/tabs/store.ts';
import { createViewCommands } from '../../../../src/ui/app/commands/view.ts';
import { projectState } from '../../../fixtures.ts';

function setup(): { store: Store; events: ChangeEvent[]; commands: ReturnType<typeof createViewCommands> } {
  const store = new Store(projectState('box'));
  store.update(['camera'], (s) => {
    s.scene.camera = { ...s.scene.camera, yaw: 77, pitch: 7, roll: 5, fov: 31, zoom: 2, panX: 0.5, panY: -0.5 };
  });
  store.endBurst();
  const events: ChangeEvent[] = [];
  store.subscribe((e) => events.push(e));
  return { store, events, commands: createViewCommands({ store }) };
}

describe('setView', () => {
  it('turns the camera to each preset, with no roll or pan, and keeps the lens and zoom', () => {
    VIEW_PRESETS.forEach((v, i) => {
      const { store, events, commands } = setup();
      const before = store.state.scene.camera;
      commands.setView(i);
      expect(store.state.scene.camera).toEqual({ ...before, yaw: v.yaw, pitch: v.pitch, roll: 0, panX: 0, panY: 0 });
      expect([...events[0].kinds]).toEqual(['camera']);
    });
  });

  it('does nothing for an index without a preset', () => {
    const { events, commands } = setup();
    commands.setView(VIEW_PRESETS.length);
    commands.setView(-1);
    expect(events).toEqual([]);
  });

  it('is one undo step', () => {
    const { store, commands } = setup();
    commands.setView(0);
    commands.setView(1);
    store.undo();
    expect(store.state.scene.camera.yaw).toBe(VIEW_PRESETS[0].yaw);
    store.undo();
    expect(store.state.scene.camera.yaw).toBe(77);
  });
});

describe('resetView', () => {
  it("gives the default camera with the model's own over it, as one undo step", () => {
    const { store, commands } = setup();
    commands.resetView();
    expect(store.state.scene.camera).toEqual({ ...DEFAULT_SCENE.camera, ...getModel('box').defaultCamera });
    store.undo();
    expect(store.state.scene.camera.yaw).toBe(77);
  });
});
