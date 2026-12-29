import { describe, expect, test, vi } from 'vitest';
import { UpdateError, UpdateFlow, type UpdateFlowDeps, type UpdateState } from './update-flow';

const NEXT = { commit: 'b'.repeat(40), changes: ['feat: một thứ mới'] };

function setup(over: Partial<UpdateFlowDeps> = {}, expected: string | null = null) {
  const calls: string[] = [];
  const states: UpdateState[] = [];
  let saved = expected;
  const deps: UpdateFlowDeps = {
    current: { commit: 'a'.repeat(40), date: null },
    unsupported: null,
    check: vi.fn(async () => NEXT),
    build: async (commit, onStep) => {
      onStep('package');
      calls.push(`build ${commit}`);
      return { commit, appPath: '/next/ShopDesk.app' };
    },
    holdWork: async () => void calls.push('hold'),
    resumeWork: () => void calls.push('resume'),
    backup: async () => void calls.push('backup'),
    restart: async (app) => void calls.push(`restart ${app}`),
    expected: { get: () => saved, set: (c) => (saved = c) },
    onChange: (s) => states.push(s),
    log: () => {},
    now: () => new Date('2026-12-26T00:00:00Z'),
    ...over,
  };
  const flow = new UpdateFlow(deps);
  const steps = () => states.flatMap((s) => (s.phase.kind === 'updating' ? [s.phase.step] : []));
  return { flow, calls, steps, deps, expected: () => saved };
}

const fail = (msg: string) => async (): Promise<never> => {
  throw new Error(msg);
};

describe('UpdateFlow', () => {
  test('nothing is built before the click; then build, finish sends, copy, restart, in that order', async () => {
    const s = setup();
    await s.flow.check();
    expect(s.flow.state().phase).toEqual({ kind: 'available', version: NEXT });
    expect(s.calls).toEqual([]);
    await s.flow.start();
    expect(s.calls).toEqual([`build ${NEXT.commit}`, 'hold', 'backup', 'restart /next/ShopDesk.app']);
    expect(s.steps()).toEqual(['fetch', 'package', 'finish_sends', 'backup', 'restart']);
    expect(s.expected()).toBe(NEXT.commit);
  });

  test('no newer version: idle, and the button does nothing', async () => {
    const s = setup({ check: async () => null });
    await s.flow.check();
    expect(s.flow.state().phase).toEqual({ kind: 'idle', checkedAt: '2026-12-26T00:00:00.000Z' });
    await s.flow.start();
    expect(s.calls).toEqual([]);
  });

  test('a failed build never touches sending and can be tried again', async () => {
    let broken = true;
    const s = setup({
      build: async () => {
        if (broken) throw new UpdateError('missing_tool', 'pnpm');
        return { commit: NEXT.commit, appPath: '/x.app' };
      },
    });
    await s.flow.check();
    await s.flow.start();
    expect(s.flow.state().phase).toEqual({ kind: 'failed', why: 'missing_tool', version: NEXT });
    expect(s.calls).toEqual([]);
    broken = false;
    await s.flow.start();
    expect(s.calls).toEqual(['hold', 'backup', 'restart /x.app']);
  });

  test.each([
    ['sends_busy', { holdWork: () => new Promise<void>(() => {}), holdTimeoutMs: 5 }],
    ['backup', { backup: fail('disk full') }],
    ['restart', { restart: fail('spawn') }],
  ] as const)('%s: gives up, and sending resumes', async (why, over) => {
    const s = setup(over);
    await s.flow.check();
    await s.flow.start();
    expect(s.flow.state().phase).toEqual({ kind: 'failed', why, version: NEXT });
    expect(s.calls.at(-1)).toBe('resume');
    expect(s.calls.some((c) => c.startsWith('restart'))).toBe(false);
    expect(s.expected()).toBeNull();
  });

  test('a second click while updating does nothing', async () => {
    const s = setup();
    await s.flow.check();
    await Promise.all([s.flow.start(), s.flow.start()]);
    expect(s.calls.filter((c) => c.startsWith('build'))).toHaveLength(1);
  });

  test('a check that fails keeps a version already found', async () => {
    const check = vi.fn<UpdateFlowDeps['check']>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(NEXT).mockRejectedValueOnce(new Error('offline'));
    const s = setup({ check });
    await s.flow.check();
    expect(s.flow.state().phase).toEqual({ kind: 'failed', why: 'check', version: null });
    await s.flow.check();
    await s.flow.check();
    expect(s.flow.state().phase.kind).toBe('available');
  });

  test('a copy that cannot update itself neither checks nor builds', async () => {
    const s = setup({ unsupported: 'dev' });
    await s.flow.check();
    await s.flow.start();
    expect(s.deps.check).not.toHaveBeenCalled();
    expect(s.calls).toEqual([]);
  });

  test('after the restart it says once whether the new version is running', () => {
    const ok = setup({}, 'a'.repeat(40));
    expect(ok.flow.takeNotice()).toBe('updated');
    expect(ok.flow.takeNotice()).toBeNull();
    expect(ok.expected()).toBeNull();
    expect(setup({}, NEXT.commit).flow.takeNotice()).toBe('incomplete');
    expect(setup().flow.takeNotice()).toBeNull();
  });
});
