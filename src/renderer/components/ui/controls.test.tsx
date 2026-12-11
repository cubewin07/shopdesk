// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { Drawer } from './Drawer';
import { Kbd } from './Kbd';
import { OverlayProvider, useOverlayOpen } from './overlay';
import { SegmentedControl } from './SegmentedControl';
import { Select } from './Select';
import { Spinner } from './Spinner';
import { Switch } from './Switch';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Switch', () => {
  test('toggles on click and Space key, and respects disabled', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch checked={false} onChange={onChange} label="Bật tự động" description="Claude trả lời tự động" />,
    );

    const toggle = screen.getByRole('switch', { name: 'Bật tự động' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Claude trả lời tự động')).toBeTruthy();

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(<Switch checked onChange={onChange} label="Bật tự động" />);
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.keyDown(toggle, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith(false);

    rerender(<Switch checked onChange={onChange} label="Bật tự động" disabled />);
    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: ' ' });
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('SegmentedControl', () => {
  test('renders radiogroup, clicks, navigates with arrow keys, and renders selected hint', () => {
    function Harness() {
      const [mode, setMode] = useState<'auto' | 'draft' | 'off'>('auto');
      return (
        <SegmentedControl
          value={mode}
          onChange={setMode}
          ariaLabel="Chế độ Claude"
          options={[
            { value: 'auto', label: 'Tự động', hint: 'Trả lời ngay' },
            { value: 'draft', label: 'Chỉ soạn nháp', hint: 'Chờ duyệt' },
            { value: 'off', label: 'Tắt', hint: 'Không trả lời' },
          ]}
        />
      );
    }

    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Chế độ Claude' });
    expect(group).toBeTruthy();
    expect(screen.getByText('Trả lời ngay')).toBeTruthy();

    const autoBtn = screen.getByRole('radio', { name: 'Tự động' });
    const draftBtn = screen.getByRole('radio', { name: 'Chỉ soạn nháp' });
    const offBtn = screen.getByRole('radio', { name: 'Tắt' });

    expect(autoBtn.getAttribute('aria-checked')).toBe('true');

    autoBtn.focus();
    fireEvent.keyDown(autoBtn, { key: 'ArrowRight' });
    expect(draftBtn.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(draftBtn);
    expect(screen.getByText('Chờ duyệt')).toBeTruthy();

    fireEvent.keyDown(draftBtn, { key: 'ArrowRight' });
    expect(offBtn.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(offBtn);

    fireEvent.keyDown(offBtn, { key: 'ArrowRight' });
    expect(autoBtn.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(autoBtn);

    fireEvent.keyDown(autoBtn, { key: 'ArrowLeft' });
    expect(offBtn.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(offBtn);

    fireEvent.click(draftBtn);
    expect(draftBtn.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Select, Spinner, Kbd', () => {
  test('Select renders native select and fires onChange', () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="Người trực" value="mcp" onChange={(e) => onChange(e.target.value)}>
        <option value="mcp">Claude Code (MCP)</option>
        <option value="autopilot">Tự động</option>
      </Select>,
    );

    const select = screen.getByLabelText('Người trực') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.value).toBe('mcp');
    fireEvent.change(select, { target: { value: 'autopilot' } });
    expect(onChange).toHaveBeenCalledWith('autopilot');
  });

  test('Spinner exposes status role when labelled and Kbd renders keycap', () => {
    render(
      <div>
        <Spinner label="Đang tải" />
        <Kbd>⌘K</Kbd>
      </div>,
    );

    expect(screen.getByRole('status', { name: 'Đang tải' })).toBeTruthy();
    expect(screen.getByText('⌘K').tagName).toBe('KBD');
  });
});

describe('Drawer', () => {
  function OverlayObserver() {
    const open = useOverlayOpen();
    return <span data-testid="drawer-overlay-open">{String(open)}</span>;
  }

  test('renders in portal, registers overlay, moves/returns focus, and closes on Escape', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <OverlayProvider>
          <OverlayObserver />
          <button type="button" onClick={() => setOpen(true)}>
            Mở ngăn
          </button>
          <Drawer open={open} onClose={() => setOpen(false)} title="Chi tiết đơn #2781" width={520}>
            <button type="button">Sao chép mã</button>
            <button type="button">Mở trên sàn</button>
          </Drawer>
        </OverlayProvider>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('drawer-overlay-open').textContent).toBe('false');

    const opener = screen.getByRole('button', { name: 'Mở ngăn' });
    opener.focus();
    fireEvent.click(opener);

    expect(screen.getByTestId('drawer-overlay-open').textContent).toBe('true');
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(dialog.style.width).toContain('520px');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng' }));

    const copyBtn = screen.getByRole('button', { name: 'Sao chép mã' });
    const openPlatformBtn = screen.getByRole('button', { name: 'Mở trên sàn' });
    openPlatformBtn.focus();
    fireEvent.keyDown(openPlatformBtn, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.keyDown(copyBtn, { key: 'Escape' });

    expect(screen.getByTestId('drawer-overlay-open').textContent).toBe('false');
    expect(document.activeElement).toBe(opener);
  });

  test('nested ConfirmDialog over Drawer: Escape closes only ConfirmDialog', () => {
    const drawerClose = vi.fn();
    const confirmClose = vi.fn();

    render(
      <OverlayProvider>
        <Drawer open onClose={drawerClose} title="Đơn hàng">
          <button type="button">Hành động</button>
          <ConfirmDialog
            open
            tone="danger"
            title="Hủy?"
            body="Xác nhận"
            confirmLabel="Đồng ý"
            cancelLabel="Hủy"
            onConfirm={() => {}}
            onClose={confirmClose}
          />
        </Drawer>
      </OverlayProvider>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(confirmClose).toHaveBeenCalledTimes(1);
    expect(drawerClose).not.toHaveBeenCalled();
  });

  test('plays 120ms exit animation before unmounting', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <Drawer open onClose={() => {}} title="Ngăn trượt">
        <p>Nội dung</p>
      </Drawer>,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    rerender(
      <Drawer open={false} onClose={() => {}} title="Ngăn trượt">
        <p>Nội dung</p>
      </Drawer>,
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
