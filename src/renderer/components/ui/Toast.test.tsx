// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ToastProvider, ToastStrip, useToast, type ToastInput } from './Toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function ToastTrigger({ input }: { input: ToastInput }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show(input)}>
      {input.title}
    </button>
  );
}

describe('Toast', () => {
  test('auto-dismisses after default duration (4s info/success, 8s error) with matching ARIA roles', () => {
    vi.useFakeTimers();

    render(
      <ToastProvider>
        <ToastTrigger input={{ tone: 'success', title: 'Đã lưu' }} />
        <ToastTrigger input={{ tone: 'error', title: 'Lưu thất bại' }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đã lưu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thất bại' }));

    expect(screen.getByRole('status').textContent).toContain('Đã lưu');
    expect(screen.getByRole('alert').textContent).toContain('Lưu thất bại');

    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.getByRole('alert')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('hovering pauses the auto-dismiss timer and mouseLeave resumes remaining time', () => {
    vi.useFakeTimers();

    render(
      <ToastProvider>
        <ToastTrigger input={{ tone: 'info', title: 'Thông báo' }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thông báo' }));
    const toast = screen.getByRole('status');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.mouseEnter(toast);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('status')).toBeTruthy();

    fireEvent.mouseLeave(toast);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByRole('status')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('action fires callback and dismisses the toast', () => {
    const onAction = vi.fn();

    render(
      <ToastProvider>
        <ToastTrigger input={{ tone: 'info', title: 'Có mục mới', action: { label: 'Mở', onClick: onAction } }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Có mục mới' }));
    expect(screen.getByRole('status')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Mở' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('close button dismisses the toast', () => {
    render(
      <ToastProvider>
        <ToastTrigger input={{ tone: 'info', title: 'Đóng được' }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đóng được' }));
    expect(screen.getByRole('status')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('a fourth toast drops the oldest so at most 3 are visible', () => {
    render(
      <ToastProvider>
        <ToastTrigger input={{ tone: 'info', title: 'Toast 1' }} />
        <ToastTrigger input={{ tone: 'info', title: 'Toast 2' }} />
        <ToastTrigger input={{ tone: 'info', title: 'Toast 3' }} />
        <ToastTrigger input={{ tone: 'info', title: 'Toast 4' }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Toast 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toast 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toast 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Toast 4' }));

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(3);
    expect(statuses.map((el) => el.textContent).join(' ')).not.toContain('Toast 1');
    expect(statuses.map((el) => el.textContent).join(' ')).toContain('Toast 2');
    expect(statuses.map((el) => el.textContent).join(' ')).toContain('Toast 3');
    expect(statuses.map((el) => el.textContent).join(' ')).toContain('Toast 4');
  });

  test('renders inside ToastStrip instead of floating viewport when ToastStrip is mounted', () => {
    render(
      <ToastProvider>
        <ToastStrip />
        <ToastTrigger input={{ tone: 'success', title: 'Trong thanh công cụ' }} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trong thanh công cụ' }));

    const strip = screen.getByTestId('toast-strip');
    expect(strip.textContent).toContain('Trong thanh công cụ');
    expect(screen.queryByTestId('toast-viewport')).toBeNull();
  });
});
