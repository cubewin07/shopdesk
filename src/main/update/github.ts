import { z } from 'zod';
import type { NewVersion } from '../../core/update/update-flow';

const COMPARE = 'https://api.github.com/repos/cubewin07/shopdesk/compare';
const MAX_CHANGES = 8;
const TIMEOUT_MS = 20_000;

const Compare = z.object({
  ahead_by: z.number().int().min(0),
  commits: z.array(z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/), commit: z.object({ message: z.string() }), parents: z.array(z.unknown()) })),
});
const Head = z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/) });

/** Commits on GitHub's main that the running app doesn't have, or null. The repo is public: no key is sent. */
export async function newerOnMain(commit: string, fetchFn: typeof fetch = fetch): Promise<NewVersion | null> {
  const get = async (url: string): Promise<unknown> => {
    const res = await fetchFn(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  };
  const diff = Compare.parse(await get(`${COMPARE}/${commit}...main`));
  if (diff.ahead_by === 0) return null;
  // The list is oldest first and stops at 250 commits, so the newest commit is asked for separately.
  const last = diff.commits.length === diff.ahead_by ? diff.commits.at(-1)?.sha : undefined;
  const head = last ?? Head.parse(await get('https://api.github.com/repos/cubewin07/shopdesk/commits/main')).sha;
  const changes = diff.commits
    .filter((c) => c.parents.length < 2) // merges say nothing new
    .map((c) => c.commit.message.split('\n')[0]!.trim())
    .reverse()
    .slice(0, MAX_CHANGES);
  return { commit: head, changes };
}
