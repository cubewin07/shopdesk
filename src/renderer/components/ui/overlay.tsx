import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

export interface OverlayEntry {
  id: string;
  parentId: string | null;
}

export interface OverlayStore {
  push: (id: string, parentId?: string | null) => void;
  remove: (id: string) => void;
  isTop: (id: string) => boolean;
  isOpen: () => boolean;
  getSnapshot: () => readonly OverlayEntry[];
  subscribe: (listener: () => void) => () => void;
}

function createOverlayStore(): OverlayStore {
  let stack: OverlayEntry[] = [];
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  return {
    push(id, parentId = null) {
      if (stack.some((entry) => entry.id === id)) return;
      const next = [...stack];
      // Child layout effects fire before their parent's on simultaneous mounts;
      // insert the parent before its first already-registered child so the child stays on top.
      const firstChildIndex = next.findIndex((entry) => entry.parentId === id);
      if (firstChildIndex >= 0) {
        next.splice(firstChildIndex, 0, { id, parentId });
      } else {
        next.push({ id, parentId });
      }
      stack = next;
      emit();
    },
    remove(id) {
      const next = stack.filter((entry) => entry.id !== id);
      if (next.length === stack.length) return;
      stack = next;
      emit();
    },
    isTop(id) {
      return stack.length > 0 && stack[stack.length - 1]!.id === id;
    },
    isOpen() {
      return stack.length > 0;
    },
    getSnapshot() {
      return stack;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const fallbackStore = createOverlayStore();
const OverlayContext = createContext<OverlayStore>(fallbackStore);
const OverlayParentContext = createContext<string | null>(null);

/** Provides a stack-ordered overlay registry for hiding native views and routing top-level keys. */
export function OverlayProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createOverlayStore);
  return <OverlayContext.Provider value={store}>{children}</OverlayContext.Provider>;
}

/** Scopes nested overlays to their parent overlay ID so simultaneous mounts preserve stack order. */
export function OverlayScope({ id, children }: { id: string; children: ReactNode }) {
  return <OverlayParentContext.Provider value={id}>{children}</OverlayParentContext.Provider>;
}

/** Exposes the underlying overlay store for synchronous checks in global key handlers. */
export function useOverlayStore(): OverlayStore {
  return useContext(OverlayContext);
}

/** Returns true while any overlay is currently active in the stack. */
export function useOverlayOpen(): boolean {
  const store = useContext(OverlayContext);
  const stack = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return stack.length > 0;
}

/** Registers an overlay while active and returns whether it is currently topmost in the stack. */
export function useRegisterOverlay(active: boolean, customId?: string): boolean {
  const generatedId = useId();
  const id = customId ?? generatedId;
  const store = useContext(OverlayContext);
  const parentId = useContext(OverlayParentContext);
  const stack = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useLayoutEffect(() => {
    if (!active) return;
    store.push(id, parentId);
    return () => store.remove(id);
  }, [active, id, parentId, store]);

  return active && stack.length > 0 && stack[stack.length - 1]!.id === id;
}
