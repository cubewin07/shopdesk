import { useEffect, useRef } from 'react';
import { useOverlayStore } from '../components/ui/overlay';

interface ParsedBinding {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

function parseBinding(spec: string): ParsedBinding {
  const parts = spec
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);

  let mod = false;
  let shift = false;
  let alt = false;
  let key = '';

  for (const part of parts) {
    if (part === 'mod' || part === 'cmd' || part === 'ctrl') mod = true;
    else if (part === 'shift') shift = true;
    else if (part === 'alt' || part === 'option') alt = true;
    else key = part === 'esc' ? 'escape' : part;
  }

  return { mod, shift, alt, key };
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  const attr = el.getAttribute('contenteditable');
  return attr === '' || attr === 'true';
}

/**
 * Registers global keyboard shortcuts (`'mod+k'`, `'mod+1'`, `'escape'`, `'j'`).
 * Single-key bindings are ignored inside editable controls and whenever an overlay is open.
 */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>): void {
  const overlayStore = useOverlayStore();
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.isComposing) return;
      const pressedKey = e.key.toLowerCase();
      const hasMod = e.metaKey || e.ctrlKey;

      for (const [spec, handler] of Object.entries(mapRef.current)) {
        const binding = parseBinding(spec);
        if (!binding.key) continue;
        if (binding.mod !== hasMod) continue;
        if (binding.alt !== e.altKey) continue;
        if (binding.shift !== e.shiftKey) continue;
        if (binding.key !== pressedKey) continue;

        if (!binding.mod && !binding.alt) {
          if (overlayStore.isOpen()) continue;
          if (binding.key !== 'escape' && isEditableTarget(e.target)) continue;
        }

        handler(e);
        return;
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [overlayStore]);
}
