/**
 * The color control: the native color picker and a hex field that accepts #rgb and #rrggbb.
 */
import { h, nextId } from '../dom.ts';
import type { Control } from './index.ts';

interface ColorOpts {
  label: string;
  get: () => string;
  set: (v: string) => void;
  disabled?: () => boolean;
}

/** A six-digit hex color, with or without its `#`. */
const HEX6 = /^#?(?<hex>[0-9a-f]{6})$/iu;
/** A three-digit hex color, with or without its `#`, and its three digits. */
const HEX3 = /^#?(?<r>[0-9a-f])(?<g>[0-9a-f])(?<b>[0-9a-f])$/iu;

/** A typed color as lowercase `#rrggbb` (the `#` is optional, `#rgb` is widened), or null if it is not one. */
export function normalizeHex(v: string): string | null {
  const s = v.trim();
  const hex = HEX6.exec(s)?.groups?.hex;
  if (hex) {
    return `#${hex.toLowerCase()}`;
  }
  const short = HEX3.exec(s)?.groups;
  if (short) {
    const { r, g, b } = short;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function colorControl(o: ColorOpts): Control {
  const id = nextId('col');
  const picker = h('input', { class: 'color-swatch', attrs: { type: 'color', 'aria-label': o.label } });
  const hex = h('input', {
    class: 'hex-input',
    attrs: { id, type: 'text', maxlength: 7, autocomplete: 'off', spellcheck: 'false' },
  });
  const el = h(
    'div',
    { class: 'ctl ctl-color' },
    h('label', { class: 'ctl-label', text: o.label, attrs: { for: id } }),
    h('span', { class: 'color-wrap' }, picker, hex),
  );
  picker.addEventListener('input', () => {
    hex.value = picker.value;
    o.set(picker.value.toLowerCase());
  });
  const commitHex = () => {
    const n = normalizeHex(hex.value);
    if (n) {
      o.set(n);
    }
    sync();
  };
  hex.addEventListener('change', commitHex);
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitHex();
      hex.blur();
    }
  });
  const sync = () => {
    const v = normalizeHex(o.get()) ?? '#000000';
    picker.value = v;
    if (document.activeElement !== hex) {
      hex.value = v;
    }
    const dis = o.disabled?.() ?? false;
    picker.disabled = dis;
    hex.disabled = dis;
    el.classList.toggle('is-disabled', dis);
  };
  sync();
  return { el, sync };
}
