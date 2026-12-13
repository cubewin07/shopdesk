// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { OverlayProvider, useRegisterOverlay } from '../components/ui/overlay';
import { useHotkeys } from './useHotkeys';

afterEach(cleanup);

function HotkeyHarness({
  bindings,
  overlayActive = false,
}: {
  bindings: Record<string, (e: KeyboardEvent) => void>;
  overlayActive?: boolean;
}) {
  useRegisterOverlay(overlayActive);
  useHotkeys(bindings);
  return (
    <div>
      <input aria-label="Ô nhập" />
      <textarea aria-label="Vùng nhập" />
      <select aria-label="Chọn">
        <option value="a">A</option>
      </select>
      <div data-testid="editable" contentEditable="true" />
    </div>
  );
}

describe('useHotkeys', () => {
  test('fires mod+k, mod+1, and single-key j outside editable controls', () => {
    const onModK = vi.fn();
    const onMod1 = vi.fn();
    const onJ = vi.fn();

    render(
      <OverlayProvider>
        <HotkeyHarness bindings={{ 'mod+k': onModK, 'mod+1': onMod1, j: onJ }} />
      </OverlayProvider>,
    );

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    expect(onModK).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(onModK).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(document.body, { key: '1', metaKey: true });
    expect(onMod1).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: 'j' });
    expect(onJ).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: 'j', metaKey: true });
    expect(onJ).toHaveBeenCalledTimes(1);
  });

  test('ignores single-key bindings inside input, textarea, select, and contenteditable, while mod+k and escape still fire', () => {
    const onJ = vi.fn();
    const onSlash = vi.fn();
    const onModK = vi.fn();
    const onEscape = vi.fn();

    render(
      <OverlayProvider>
        <HotkeyHarness bindings={{ j: onJ, '/': onSlash, 'mod+k': onModK, escape: onEscape }} />
      </OverlayProvider>,
    );

    const textarea = screen.getByLabelText('Vùng nhập');
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'j' });
    fireEvent.keyDown(textarea, { key: '/' });
    expect(onJ).not.toHaveBeenCalled();
    expect(onSlash).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, { key: 'k', metaKey: true });
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(onModK).toHaveBeenCalledTimes(1);
    expect(onEscape).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText('Ô nhập');
    input.focus();
    fireEvent.keyDown(input, { key: 'j' });
    expect(onJ).not.toHaveBeenCalled();

    const select = screen.getByLabelText('Chọn');
    select.focus();
    fireEvent.keyDown(select, { key: 'j' });
    expect(onJ).not.toHaveBeenCalled();

    const editable = screen.getByTestId('editable');
    fireEvent.keyDown(editable, { key: 'j' });
    expect(onJ).not.toHaveBeenCalled();
  });

  test('does not fire escape or single-key shortcuts while an overlay is open', () => {
    const onEscape = vi.fn();
    const onJ = vi.fn();

    render(
      <OverlayProvider>
        <HotkeyHarness bindings={{ escape: onEscape, j: onJ }} overlayActive />
      </OverlayProvider>,
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(onEscape).not.toHaveBeenCalled();
    expect(onJ).not.toHaveBeenCalled();
  });
});
