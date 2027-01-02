/**
 * How the Render tab's sections read and change the render settings in the store: the image's and the
 * animation's.
 */
import type { AnimationSettings, RenderSettings } from '../../../core/types/render.ts';
import { DEFAULT_ANIMATION } from '../../../core/defaults.ts';
import type { AppContext } from '../../context.ts';

/** The image's render settings. */
export const renderSettingsOf = (ctx: AppContext): RenderSettings => ctx.store.state.render;

/** Change the render settings. */
export const updateRenderSettings = (ctx: AppContext, fn: (e: RenderSettings) => void): void =>
  ctx.store.update(['render'], (s) => fn(s.render));

/** Current animation settings (defaults until the user changes something). */
export const animationOf = (ctx: AppContext): AnimationSettings => renderSettingsOf(ctx).animation ?? DEFAULT_ANIMATION;

/** Mutate the animation settings (created from a COPY of the defaults on first use). */
export const updateAnimation = (ctx: AppContext, fn: (a: AnimationSettings) => void): void =>
  updateRenderSettings(ctx, (e) => {
    e.animation ??= { ...DEFAULT_ANIMATION };
    fn(e.animation);
  });
