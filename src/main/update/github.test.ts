import { expect, test, vi } from 'vitest';
import { newerOnMain } from './github';

const sha = (c: string) => c.repeat(40);
const commit = (c: string, message: string, parents = 1) => ({ sha: sha(c), commit: { message }, parents: Array.from({ length: parents }, () => ({})) });
const answering = (...bodies: unknown[]) => {
  const f = vi.fn<typeof fetch>();
  for (const b of bodies) f.mockResolvedValueOnce(new Response(JSON.stringify(b)));
  return f;
};

const passed = (...shas: string[]) => ({ workflow_runs: shas.map((head_sha) => ({ head_sha })) });

test('offers the newest commit whose checks passed on main, and lists what is new up to it, without merges', async () => {
  const f = answering(passed(sha('3'), sha('1')), { ahead_by: 3, commits: [commit('1', 'fix: một\n\nchi tiết'), commit('2', 'feat: hai'), commit('3', 'Merge pull request #17', 2)] });
  expect(await newerOnMain(sha('a'), f)).toEqual({ commit: sha('3'), changes: ['feat: hai', 'fix: một'] });
  const [runs, compare] = f.mock.calls.map((c) => new URL(String(c[0])));
  expect(runs!.pathname).toBe('/repos/cubewin07/shopdesk/actions/workflows/ci.yml/runs');
  // Pushes to main only: a pull request's own run says nothing about main.
  expect(Object.fromEntries(runs!.searchParams)).toMatchObject({ branch: 'main', event: 'push', status: 'success' });
  expect(compare!.pathname).toBe(`/repos/cubewin07/shopdesk/compare/${sha('a')}...${sha('3')}`);
});

test('nothing to offer while no commit on main has passed', async () => {
  const f = answering(passed());
  expect(await newerOnMain(sha('a'), f)).toBeNull();
  expect(f).toHaveBeenCalledOnce();
});

test('nothing newer: the newest that passed is the running one, or older', async () => {
  const same = answering(passed(sha('a')));
  expect(await newerOnMain(sha('a'), same)).toBeNull();
  expect(same).toHaveBeenCalledOnce();
  expect(await newerOnMain(sha('a'), answering(passed(sha('1')), { ahead_by: 0, commits: [] }))).toBeNull();
});

test('an error or an unexpected answer throws', async () => {
  await expect(newerOnMain(sha('a'), async () => new Response('{}', { status: 403 }))).rejects.toThrow('403');
  await expect(newerOnMain(sha('a'), answering({ nope: 1 }))).rejects.toThrow();
  await expect(newerOnMain(sha('a'), answering(passed(sha('1')), { nope: 1 }))).rejects.toThrow();
});
