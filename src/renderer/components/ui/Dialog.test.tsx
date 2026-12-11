// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Dialog', () => {
  test('renders in a portal with dialog role, aria-modal, aria-labelledby and aria-describedby', () => {
    const { container } = render(
      <Dialog open onClose={() => {}} title="Xác nhận" description="Chi tiết hành động">
        <button type="button">Đóng</button>
      </Dialog>,
    );

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const titleId = dialog.getAttribute('aria-labelledby');
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId!)?.textContent).toBe('Xác nhận');

    const descId = dialog.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    expect(document.getElementById(descId!)?.textContent).toBe('Chi tiết hành động');
  });

  test('Escape closes when dismissible and does nothing when dismissible={false}', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open onClose={onClose} title="Hộp thoại">
        <button type="button">Nút</button>
      </Dialog>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Dialog open onClose={onClose} title="Hộp thoại" dismissible={false}>
        <button type="button">Nút</button>
      </Dialog>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('backdrop click closes when dismissible, ignores inside clicks and non-dismissible', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open onClose={onClose} title="Hộp thoại">
        <button type="button">Bên trong</button>
      </Dialog>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Bên trong' }));
    expect(onClose).not.toHaveBeenCalled();

    const backdrop = screen.getByTestId('dialog-backdrop');
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Dialog open onClose={onClose} title="Hộp thoại" dismissible={false}>
        <button type="button">Bên trong</button>
      </Dialog>,
    );
    const nonDismissibleBackdrop = screen.getByTestId('dialog-backdrop');
    fireEvent.mouseDown(nonDismissibleBackdrop);
    fireEvent.click(nonDismissibleBackdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('moves focus inside on open and returns focus to the opener on close', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Mở hộp thoại
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} title="Hộp thoại">
            <button type="button">Đầu tiên</button>
            <button type="button" onClick={() => setOpen(false)}>
              Đóng
            </button>
          </Dialog>
        </div>
      );
    }

    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Mở hộp thoại' });
    opener.focus();
    expect(document.activeElement).toBe(opener);

    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đầu tiên' }));

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(document.activeElement).toBe(opener);
  });

  test('focuses [data-autofocus] element first when present', () => {
    render(
      <Dialog open onClose={() => {}} title="Tự chọn">
        <button type="button">Đầu tiên</button>
        <input aria-label="Tên" data-autofocus="" />
      </Dialog>,
    );

    expect(document.activeElement).toBe(screen.getByLabelText('Tên'));
  });

  test('Tab and Shift+Tab wrap inside the dialog', () => {
    render(
      <Dialog
        open
        onClose={() => {}}
        title="Bẫy focus"
        footer={
          <>
            <button type="button">Hủy</button>
            <button type="button">Lưu</button>
          </>
        }
      >
        <button type="button">Đầu tiên</button>
      </Dialog>,
    );

    const first = screen.getByRole('button', { name: 'Đầu tiên' });
    const last = screen.getByRole('button', { name: 'Lưu' });

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  test('plays exit animation for 120ms before unmounting', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <Dialog open onClose={() => {}} title="Thoát">
        <p>Nội dung</p>
      </Dialog>,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    rerender(
      <Dialog open={false} onClose={() => {}} title="Thoát">
        <p>Nội dung</p>
      </Dialog>,
    );

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByRole('dialog')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ConfirmDialog', () => {
  test('calls onConfirm once on double click, shows spinner and blocks close while pending', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        open
        tone="danger"
        title="Xóa shop?"
        body="Hành động này sẽ gỡ shop khỏi danh sách."
        confirmLabel="Xóa"
        cancelLabel="Hủy"
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );

    const confirmBtn = screen.getByRole('button', { name: 'Xóa' });
    const cancelBtn = screen.getByRole('button', { name: 'Hủy' });
    expect(confirmBtn.className).toContain('btn-danger');

    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
    expect((cancelBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('confirm-spinner')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      resolveConfirm();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  test('uses btn-primary when tone is neutral', () => {
    render(
      <ConfirmDialog
        open
        tone="neutral"
        title="Tiếp tục?"
        body="Xác nhận thực hiện."
        confirmLabel="Đồng ý"
        cancelLabel="Hủy"
        onConfirm={() => {}}
        onClose={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Đồng ý' }).className).toContain('btn-primary');
  });
});
