import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { postIssue } from './gh';

const issue = { title: 'Lỗi "gửi" $(whoami)', body: "dòng 1\ndòng 'hai'", labels: ['bug'] };

/** A stand-in for gh. Nothing here ever reaches GitHub. */
function fakeGh(body: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-gh-'));
  const file = path.join(dir, 'gh');
  writeFileSync(file, `#!/bin/zsh\n${body}\n`);
  chmodSync(file, 0o755);
  return { file, dir };
}

test('posts the issue as JSON on stdin and returns its number and labels', async () => {
  const { file, dir } = fakeGh(`print -rl -- "$@" > "\${0:h}/args"\ncat > "\${0:h}/stdin"\nprint "profile noise"\nprint '{"number":18,"labels":["bug"]}'`);
  expect(await postIssue(issue, { gh: file })).toEqual({ ok: true, number: 18, labels: ['bug'] });
  expect(JSON.parse(readFileSync(path.join(dir, 'stdin'), 'utf8'))).toEqual(issue);
  const args = readFileSync(path.join(dir, 'args'), 'utf8');
  expect(args).toContain('repos/cubewin07/shopdesk/issues');
  expect(args).not.toContain('whoami');
});

test('each failure has its reason', async () => {
  const why = async (body: string) => {
    const r = await postIssue(issue, { gh: fakeGh(`cat > /dev/null\n${body}`).file });
    return r.ok ? 'ok' : r.why;
  };
  expect(await why('exit 4')).toBe('logged_out');
  expect(await why('print -u2 "gh: Bad credentials (HTTP 401)"; exit 1')).toBe('logged_out');
  for (const code of [403, 404, 410]) expect(await why(`print -u2 "gh: No (HTTP ${code})"; exit 1`)).toBe('no_access');
  expect(await why('print -u2 "error connecting to api.github.com"; exit 1')).toBe('offline');
  expect(await why('print -u2 "gh: Validation Failed (HTTP 422)"; exit 1')).toBe('refused');
  expect(await why('print -u2 "gh: Bad Gateway (HTTP 502)"; exit 1')).toBe('unclear');
  expect(await why('print -u2 "read: connection reset by peer"; exit 1')).toBe('unclear');
  expect(await why('print "not json"')).toBe('unclear');
}, 30_000); // starts ten shells one after another: over 5 s when the project is on a slow external drive

test('gh is not installed', async () => {
  expect(await postIssue(issue, { gh: 'no-such-gh-command' })).toMatchObject({ ok: false, why: 'missing_gh' });
});

test('no answer in time is unclear, and gh is stopped', async () => {
  const { file, dir } = fakeGh('sleep 1.5\ntouch "${0:h}/late"');
  expect(await postIssue(issue, { gh: file, timeoutMs: 700 })).toMatchObject({ ok: false, why: 'unclear' });
  await new Promise((r) => setTimeout(r, 1500));
  expect(existsSync(path.join(dir, 'late'))).toBe(false);
});
