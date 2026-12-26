import { expect, test, vi } from 'vitest';
import { newerOnMain } from './github';

const sha = (c: string) => c.repeat(40);
const commit = (c: string, message: string, parents = 1) => ({ sha: sha(c), commit: { message }, parents: Array.from({ length: parents }, () => ({})) });
const answering = (...bodies: unknown[]) => {
  const f = vi.fn<typeof fetch>();
  for (const b of bodies) f.mockResolvedValueOnce(new Response(JSON.stringify(b)));
  return f;
};

test('lists what is new, newest first, without merges', async () => {
  const f = answering({ ahead_by: 3, commits: [commit('1', 'fix: một\n\nchi tiết'), commit('2', 'feat: hai'), commit('3', 'Merge pull request #17', 2)] });
  expect(await newerOnMain(sha('a'), f)).toEqual({ commit: sha('3'), changes: ['feat: hai', 'fix: một'] });
  expect(f.mock.calls[0]![0]).toBe(`https://api.github.com/repos/cubewin07/shopdesk/compare/${sha('a')}...main`);
});

test('nothing newer', async () => {
  expect(await newerOnMain(sha('a'), answering({ ahead_by: 0, commits: [] }))).toBeNull();
});

test('a cut-off list asks for the newest commit', async () => {
  expect((await newerOnMain(sha('a'), answering({ ahead_by: 300, commits: [commit('1', 'fix: một')] }, { sha: sha('f') })))?.commit).toBe(sha('f'));
});

test('an error or an unexpected answer throws', async () => {
  await expect(newerOnMain(sha('a'), async () => new Response('{}', { status: 403 }))).rejects.toThrow('403');
  await expect(newerOnMain(sha('a'), answering({ nope: 1 }))).rejects.toThrow();
});
