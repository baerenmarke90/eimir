/**
 * The text typed into a list's entry field. It lives beside the field, so
 * closing the field, opening another one or a late failure never loses it.
 */
export interface ListEntryDraft {
  get: () => { title: string; quantity: string };
  set: (change: { title?: string; quantity?: string }) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createListEntryDraft(): ListEntryDraft {
  let value = { title: '', quantity: '' };
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (change) => {
      value = { ...value, ...change };
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
