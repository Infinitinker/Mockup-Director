/**
 * Parameter values the model tests build with: the defaults, every number parameter at its min or at its max, and
 * the defaults with each option of each select parameter.
 */
import type { ModelDefinition, NumberParamDef, ParamValues } from '../../src/core/types/model.ts';

export type ParamSet = 'defaults' | 'all at min' | 'all at max';

export function numberParams(model: ModelDefinition): NumberParamDef[] {
  return model.params.filter((p): p is NumberParamDef => p.type === 'number');
}

export function paramValues(model: ModelDefinition, set: ParamSet): ParamValues {
  const out: ParamValues = {};
  for (const p of model.params) {
    out[p.id] = p.default;
  }
  if (set === 'defaults') {
    return out;
  }
  for (const p of numberParams(model)) {
    out[p.id] = set === 'all at min' ? p.min : p.max;
  }
  return out;
}

/** For each option of each select parameter, the defaults with that parameter set to it. */
export function selectChoices(model: ModelDefinition): [string, ParamValues][] {
  return model.params.flatMap((p): [string, ParamValues][] =>
    p.type === 'select'
      ? p.options.map((o): [string, ParamValues] => [
          `${p.id} ${o.value}`,
          { ...paramValues(model, 'defaults'), [p.id]: o.value },
        ])
      : [],
  );
}
