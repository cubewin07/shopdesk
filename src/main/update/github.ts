import { z } from 'zod';
import type { NewVersion } from '../../core/update/update-flow';

const REPO = 'https://api.github.com/repos/cubewin07/shopdesk';
/** Runs of .github/workflows/ci.yml for main itself that passed, newest first. */
const PASSED = `${REPO}/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1`;
const MAX_CHANGES = 8;
const TIMEOUT_MS = 20_000;

const Sha = z.string().regex(/^[0-9a-f]{40}$/);
const Runs = z.object({ workflow_runs: z.array(z.object({ head_sha: Sha })) });
const Compare = z.object({
  ahead_by: z.number().int().min(0),
  commits: z.array(z.object({ sha: Sha, commit: z.object({ message: z.string() }), parents: z.array(z.unknown()) })),
});

/**
 * The newest commit on GitHub's main that passed CI, if the running app doesn't have it yet, or null.
 * The repo is public: no key is sent.
 */
export async function newerOnMain(commit: string, fetchFn: typeof fetch = fetch): Promise<NewVersion | null> {
  const get = async (url: string): Promise<unknown> => {
    const res = await fetchFn(url, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  };
  const passed = Runs.parse(await get(PASSED)).workflow_runs[0]?.head_sha;
  if (!passed || passed === commit) return null;
  // The list is oldest first and stops at 250 commits.
  const diff = Compare.parse(await get(`${REPO}/compare/${commit}...${passed}`));
  if (diff.ahead_by === 0) return null; // the running one is newer
  const changes = diff.commits
    .filter((c) => c.parents.length < 2) // merges say nothing new
    .map((c) => c.commit.message.split('\n')[0]!.trim())
    .reverse()
    .slice(0, MAX_CHANGES);
  return { commit: passed, changes };
}
