/** An element for the interface's tests in Node: it keeps its classes and listeners, and fires events at them. */

/** The element's listeners, by event type. */
type Listeners = Map<string, ((e: Event) => void)[]>;

export interface FakeElement {
  /** The element, to hand to the code under test. */
  el: HTMLElement;
  /** Its classes. */
  classes: Set<string>;
  /** Calls the listeners of `type` with `event`. */
  fire: (type: string, event: object) => void;
}

export function fakeElement(): FakeElement {
  const classes = new Set<string>();
  const listeners: Listeners = new Map();
  const el = {
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    addEventListener: (type: string, fn: (e: Event) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
  } as unknown as HTMLElement;
  return {
    el,
    classes,
    fire: (type, event) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({ target: el, ...event } as unknown as Event);
      }
    },
  };
}

/** A drag event carrying `files`, of the data types `types`. */
export function dragEvent(files: File[], types = files.length > 0 ? ['Files'] : []) {
  return { dataTransfer: { types, files, dropEffect: 'none' }, preventDefault: () => undefined };
}
