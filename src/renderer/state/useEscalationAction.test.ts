// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ActResult, ShopDeskApi } from '../../shared/ipc';
import { vi as labels } from '../i18n/vi';
import { useEscalationAction } from './useEscalationAction';

function mockAct(impl: () => Promise<ActResult>) {
  const actFn = vi.fn(impl);
  window.shopdesk = { escalations: { act: actFn } } as unknown as ShopDeskApi;
  return actFn;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useEscalationAction', () => {
  test('calls escalations.act, manages busy, and triggers onDone when done', async () => {
    let resolveAct!: (value: ActResult) => void;
    const actFn = mockAct(
      () =>
        new Promise<ActResult>((resolve) => {
          resolveAct = resolve;
        }),
    );
    const onDone = vi.fn();
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBeNull();

    let runPromise!: Promise<void>;
    act(() => {
      runPromise = result.current.run('send');
    });
    expect(result.current.busy).toBe(true);
    expect(actFn).toHaveBeenCalledWith('e1', 'send', undefined);

    await act(async () => {
      resolveAct({ status: 'done' });
      await runPromise;
    });

    expect(result.current.busy).toBe(false);
    expect(result.current.error).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith('send');
  });

  test('ignores re-entry while busy (including synchronous double-click)', async () => {
    let resolveAct!: (value: ActResult) => void;
    const actFn = mockAct(
      () =>
        new Promise<ActResult>((resolve) => {
          resolveAct = resolve;
        }),
    );
    const onDone = vi.fn();
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    let p1!: Promise<void>;
    let p2!: Promise<void>;
    act(() => {
      p1 = result.current.run('send');
      p2 = result.current.run('send');
    });
    expect(result.current.busy).toBe(true);
    expect(actFn).toHaveBeenCalledTimes(1);

    let p3!: Promise<void>;
    act(() => {
      p3 = result.current.run('edit', 'edited');
    });
    expect(actFn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAct({ status: 'done' });
      await Promise.all([p1, p2, p3]);
    });

    expect(result.current.busy).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('maps blocked result to plain Vietnamese reasons without calling onDone', async () => {
    mockAct(async () => ({ status: 'blocked', reasons: ['phone', 'url'] }));
    const onDone = vi.fn();
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    await act(async () => {
      await result.current.run('edit', '0901234567 http://x.vn');
    });

    expect(result.current.busy).toBe(false);
    expect(result.current.error).toEqual([labels.inbox.blockedTitle, labels.inbox.reasons.phone, labels.inbox.reasons.url]);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('maps stale result to stale message without calling onDone', async () => {
    mockAct(async () => ({ status: 'stale' }));
    const onDone = vi.fn();
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    await act(async () => {
      await result.current.run('send');
    });

    expect(result.current.error).toEqual([labels.inbox.stale]);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('maps invalid results including escalation resolved elsewhere (not_pending)', async () => {
    const onDone = vi.fn();
    let nextResult: ActResult = { status: 'invalid', error: 'not_pending' };
    mockAct(async () => nextResult);
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    await act(async () => {
      await result.current.run('send');
    });
    expect(result.current.error).toEqual(['Mục này đã được xử lý']);
    expect(onDone).not.toHaveBeenCalled();

    nextResult = { status: 'invalid', error: 'text_required' };
    await act(async () => {
      await result.current.run('edit', '');
    });
    expect(result.current.error).toEqual([labels.approvals.errors.text_required]);

    nextResult = { status: 'invalid', error: 'no_draft' };
    await act(async () => {
      await result.current.run('send');
    });
    expect(result.current.error).toEqual([labels.approvals.errors.no_draft]);

    nextResult = { status: 'invalid', error: 'some_unknown_error' };
    await act(async () => {
      await result.current.run('send');
    });
    expect(result.current.error).toEqual([labels.inbox.invalid]);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('sets generic failure error when act rejects', async () => {
    mockAct(async () => {
      throw new Error('ipc failure');
    });
    const onDone = vi.fn();
    const { result } = renderHook(() => useEscalationAction('e1', onDone));

    await act(async () => {
      await result.current.run('send');
    });

    expect(result.current.busy).toBe(false);
    expect(result.current.error).toEqual([labels.inbox.failed]);
    expect(onDone).not.toHaveBeenCalled();
  });

  test('does not crash or call onDone if unmounted during flight', async () => {
    let resolveAct!: (value: ActResult) => void;
    mockAct(
      () =>
        new Promise<ActResult>((resolve) => {
          resolveAct = resolve;
        }),
    );
    const onDone = vi.fn();
    const { result, unmount } = renderHook(() => useEscalationAction('e1', onDone));

    let runPromise!: Promise<void>;
    act(() => {
      runPromise = result.current.run('send');
    });
    unmount();

    await act(async () => {
      resolveAct({ status: 'done' });
      await runPromise;
    });

    expect(onDone).not.toHaveBeenCalled();
  });
});
