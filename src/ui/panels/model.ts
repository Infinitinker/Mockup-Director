/**
 * The Model tab: one control per parameter of the active model, in sections by the parameter's group, and
 * Restore defaults.
 */
import type { ParamDef, ParamValue } from '../../core/types/model.ts';
import { defaultParams } from '../../core/defaults.ts';
import { getModel } from '../../models/registry.ts';
import type { AppContext } from '../context.ts';
import { h } from '../dom.ts';
import { ICONS } from '../icons.ts';
import type { Control } from '../controls/index.ts';
import { colorControl } from '../controls/color.ts';
import { numberControl } from '../controls/number.ts';
import { section } from '../controls/section.ts';
import { segmentedControl } from '../controls/segmented.ts';
import { selectControl } from '../controls/select.ts';
import { switchControl } from '../controls/switch.ts';
import { completeParams, snapToStep } from '../../models/params.ts';

const UNIT_LABEL: Record<string, string> = { mm: 'mm', deg: '°', '%': '%', '': '' };

/** The parameters of one section of the Model tab, and its title. */
interface ParamGroup {
  title: string;
  defs: ParamDef[];
}

/**
 * The parameters by group, keeping the order of first appearance; those without a group go under the key
 * `__general`, titled General. The key is part of the section's stored collapsed key: it must never change.
 */
export function groupParams(params: ParamDef[]): Map<string, ParamGroup> {
  const groups = new Map<string, ParamGroup>();
  for (const def of params) {
    const key = def.group ?? '__general';
    const title = def.group ?? 'General';
    let group = groups.get(key);
    if (!group) {
      group = { title, defs: [] };
      groups.set(key, group);
    }
    group.defs.push(def);
  }
  return groups;
}

/** Whether a select parameter's options read best as a segmented control: short lists do, long ones as a menu. */
export function fitsSegmented(options: { label: string }[]): boolean {
  const totalLen = options.reduce((n, o) => n + o.label.length, 0);
  return options.length <= 3 && totalLen <= 26;
}

export function createModelPanel(ctx: AppContext): { el: HTMLElement } {
  const el = h('div', { class: 'panel panel-model' });
  let controls: Control[] = [];

  const current = () => {
    const s = ctx.store.state;
    const model = getModel(s.modelId);
    return { model, params: completeParams(model, s.params[model.id]) };
  };

  const setParam = (id: string, v: ParamValue) => {
    const { model } = current();
    ctx.store.update(['params'], (s) => {
      const p = { ...defaultParams(model), ...(s.params[model.id] ?? {}) };
      p[id] = v;
      s.params[model.id] = p;
    });
  };

  const controlFor = (def: ParamDef): Control => {
    switch (def.type) {
      case 'number':
        return numberControl({
          label: def.label,
          min: def.min,
          max: def.max,
          step: def.step,
          unit: def.unit ? UNIT_LABEL[def.unit] : undefined,
          get: () => current().params[def.id] as number,
          set: (v) => setParam(def.id, snapToStep(v, def.step, def.min, def.max)),
        });
      case 'boolean':
        return switchControl({
          label: def.label,
          get: () => current().params[def.id] as boolean,
          set: (v) => setParam(def.id, v),
        });
      case 'select': {
        const opts = def.options;
        if (fitsSegmented(opts)) {
          return segmentedControl<string>({
            label: def.label,
            options: opts,
            get: () => current().params[def.id] as string,
            set: (v) => setParam(def.id, v),
          });
        }
        return selectControl({
          label: def.label,
          options: opts,
          get: () => current().params[def.id] as string,
          set: (v) => setParam(def.id, v),
        });
      }
      case 'color':
        return colorControl({
          label: def.label,
          get: () => current().params[def.id] as string,
          set: (v) => setParam(def.id, v),
        });
    }
  };

  const refresh = () => {
    el.replaceChildren();
    controls = [];
    const { model } = current();
    el.appendChild(
      h(
        'div',
        { class: 'panel-header' },
        h(
          'div',
          {},
          h('div', { class: 'panel-title', text: model.name }),
          model.description ? h('div', { class: 'panel-sub', text: model.description }) : null,
        ),
      ),
    );
    if (model.params.length === 0) {
      el.appendChild(h('p', { class: 'empty-state', text: 'This model has no parameters.' }));
      return;
    }
    for (const [key, g] of groupParams(model.params)) {
      const ctls = g.defs.map(controlFor);
      controls.push(...ctls);
      el.appendChild(
        section(
          `model.${model.id}.${key}`,
          g.title,
          ctls.map((c) => c.el),
        ),
      );
    }
    el.appendChild(
      h(
        'div',
        { class: 'panel-footer' },
        h(
          'button',
          {
            class: 'btn',
            attrs: { type: 'button' },
            on: {
              click: () =>
                ctx.store.update(['params'], (s) => {
                  s.params[model.id] = defaultParams(model);
                }),
            },
          },
          h('span', { class: 'btn-icon', html: ICONS.reset }),
          h('span', { class: 'btn-text', text: 'Restore defaults' }),
        ),
      ),
    );
  };

  ctx.store.subscribe((e) => {
    if (e.kinds.has('model')) {
      refresh();
    } else if (e.kinds.has('params')) {
      controls.forEach((c) => {
        c.sync();
      });
    }
  });
  refresh();
  return { el };
}
