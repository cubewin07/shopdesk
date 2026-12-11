// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { OverlayProvider, useOverlayOpen, useRegisterOverlay } from './overlay';

afterEach(cleanup);

function Probe({ active, label }: { active: boolean; label: string }) {
  const isTop = useRegisterOverlay(active);
  return <span data-testid={`top-${label}`}>{String(isTop)}</span>;
}

function OpenObserver() {
  const open = useOverlayOpen();
  return <span data-testid="overlay-open">{String(open)}</span>;
}

describe('overlay registry', () => {
  test('two overlays registered: one closed -> still open; both closed -> false', () => {
    const { rerender } = render(
      <OverlayProvider>
        <Probe active={false} label="a" />
        <Probe active={false} label="b" />
        <OpenObserver />
      </OverlayProvider>,
    );

    expect(screen.getByTestId('overlay-open').textContent).toBe('false');

    rerender(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active={false} label="b" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active label="b" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active={false} label="a" />
        <Probe active label="b" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active={false} label="a" />
        <Probe active={false} label="b" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('false');
  });

  test('tracks stack registration order and topmost status', () => {
    const { rerender } = render(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active={false} label="b" />
        <Probe active={false} label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );

    expect(screen.getByTestId('top-a').textContent).toBe('true');
    expect(screen.getByTestId('top-b').textContent).toBe('false');

    rerender(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active label="b" />
        <Probe active={false} label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('top-a').textContent).toBe('false');
    expect(screen.getByTestId('top-b').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active={false} label="b" />
        <Probe active={false} label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('top-a').textContent).toBe('true');
    expect(screen.getByTestId('top-b').textContent).toBe('false');

    rerender(
      <OverlayProvider>
        <Probe active label="a" />
        <Probe active={false} label="b" />
        <Probe active label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('top-a').textContent).toBe('false');
    expect(screen.getByTestId('top-c').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active={false} label="a" />
        <Probe active={false} label="b" />
        <Probe active label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('true');
    expect(screen.getByTestId('top-c').textContent).toBe('true');

    rerender(
      <OverlayProvider>
        <Probe active={false} label="a" />
        <Probe active={false} label="b" />
        <Probe active={false} label="c" />
        <OpenObserver />
      </OverlayProvider>,
    );
    expect(screen.getByTestId('overlay-open').textContent).toBe('false');
  });

  test('nested ConfirmDialog over Dialog: Escape closes only the top one', () => {
    const outerCloseSpy = vi.fn();
    const innerCloseSpy = vi.fn();

    function Harness() {
      const [outerOpen, setOuterOpen] = useState(false);
      const [innerOpen, setInnerOpen] = useState(false);
      return (
        <OverlayProvider>
          <button type="button" onClick={() => setOuterOpen(true)}>
            Mở ngoài
          </button>
          <Dialog
            open={outerOpen}
            onClose={() => {
              outerCloseSpy();
              setOuterOpen(false);
            }}
            title="Hộp thoại ngoài"
          >
            <button type="button" onClick={() => setInnerOpen(true)}>
              Mở xác nhận
            </button>
            <ConfirmDialog
              open={innerOpen}
              tone="danger"
              title="Xác nhận bên trong"
              body="Bạn chắc chứ?"
              confirmLabel="Đồng ý"
              cancelLabel="Hủy"
              onConfirm={() => {}}
              onClose={() => {
                innerCloseSpy();
                setInnerOpen(false);
              }}
            />
          </Dialog>
        </OverlayProvider>
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Mở ngoài' }));
    const innerTrigger = screen.getByRole('button', { name: 'Mở xác nhận' });
    innerTrigger.focus();
    fireEvent.click(innerTrigger);

    expect(screen.getAllByRole('dialog')).toHaveLength(2);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(innerCloseSpy).toHaveBeenCalledTimes(1);
    expect(outerCloseSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(innerTrigger);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(outerCloseSpy).toHaveBeenCalledTimes(1);
  });

  test('nested ConfirmDialog over Dialog: Tab wraps only inside the top overlay', () => {
    render(
      <OverlayProvider>
        <Dialog open onClose={() => {}} title="Ngoài">
          <button type="button">Nút ngoài</button>
          <ConfirmDialog
            open
            tone="neutral"
            title="Trong"
            body="Nội dung"
            confirmLabel="Xác nhận"
            cancelLabel="Hủy"
            onConfirm={() => {}}
            onClose={() => {}}
          />
        </Dialog>
      </OverlayProvider>,
    );

    const cancelBtn = screen.getByRole('button', { name: 'Hủy' });
    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận' });

    confirmBtn.focus();
    fireEvent.keyDown(confirmBtn, { key: 'Tab' });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.keyDown(cancelBtn, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);
  });

  test('simultaneous nested mount: Escape closes only the inner ConfirmDialog', () => {
    const outerClose = vi.fn();
    const innerClose = vi.fn();

    render(
      <OverlayProvider>
        <Dialog open onClose={outerClose} title="Ngoài">
          <button type="button">Nút ngoài</button>
          <ConfirmDialog
            open
            tone="danger"
            title="Trong"
            body="Nội dung"
            confirmLabel="Xóa"
            cancelLabel="Hủy"
            onConfirm={() => {}}
            onClose={innerClose}
          />
        </Dialog>
      </OverlayProvider>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(innerClose).toHaveBeenCalledTimes(1);
    expect(outerClose).not.toHaveBeenCalled();
  });
});
