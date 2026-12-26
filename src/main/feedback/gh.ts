import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { Issue, PostFailure } from '../../core/feedback/feedback';

export const REPO = 'cubewin07/shopdesk';
const TIMEOUT_MS = 30_000;
const Posted = z.object({ number: z.number().int().positive(), labels: z.array(z.string()) });

export type PostResult = { ok: true; number: number; labels: string[] } | { ok: false; why: PostFailure; detail: string };

function reason(code: number | null, stderr: string): PostFailure {
  if (code === 127) return 'missing_gh';
  if (code === 4) return 'logged_out';
  const status = Number(/\(HTTP (\d{3})\)/.exec(stderr)?.[1] ?? 0);
  if (status === 401) return 'logged_out';
  if (status === 403 || status === 404 || status === 410) return 'no_access';
  if (status >= 400 && status < 500) return 'refused';
  // gh says this when it could not reach GitHub at all, so nothing was posted.
  if (status === 0 && /error connecting to/.test(stderr)) return 'offline';
  return 'unclear';
}

/** Posts one issue with the gh login of this Mac. Never tries twice: after `unclear`, the issue may exist. */
export function postIssue(issue: Issue, { gh = 'gh', timeoutMs = TIMEOUT_MS }: { gh?: string; timeoutMs?: number } = {}): Promise<PostResult> {
  const args = ['api', '--hostname', 'github.com', '--method', 'POST', `repos/${REPO}/issues`, '--input', '-', '--jq', '{number, labels: [.labels[].name]}'];
  return new Promise((resolve) => {
    // A login shell, for the PATH that Terminal has. Its own process group, so a timeout ends gh too.
    const child = spawn('/bin/zsh', ['-lc', 'exec "$0" "$@"', gh, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
    });
    let stdout = '';
    let stderr = '';
    const finish = (r: PostResult) => {
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
      finish({ ok: false, why: 'unclear', detail: `no answer in ${timeoutMs} ms` });
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (s: string) => (stdout += s));
    child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr += s));
    child.on('error', (e) => finish({ ok: false, why: 'missing_gh', detail: String(e) }));
    child.on('close', (code) => {
      if (code !== 0) return finish({ ok: false, why: reason(code, stderr), detail: `gh ended with ${code}: ${stderr.trim().split('\n').at(-1) ?? ''}` });
      // The person's shell profile may print something first; gh's answer is the last line.
      let answer: unknown;
      try {
        answer = JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
      } catch {
        answer = null;
      }
      const posted = Posted.safeParse(answer);
      finish(posted.success ? { ok: true, ...posted.data } : { ok: false, why: 'unclear', detail: 'gh gave an unexpected answer' });
    });
    child.stdin.on('error', () => {}); // gh ended before reading; its exit code says why
    child.stdin.end(JSON.stringify(issue));
  });
}
