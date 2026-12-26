import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Repair, repairArgs, repairWorkDir, type RepairDeps } from './repair';

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let dir: string;
let repo: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'repair-')));
  repo = path.join(dir, 'repo');
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git(repo, 'config', 'user.name', 'owner');
  git(repo, 'config', 'user.email', 'owner@example.com');
  writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'one');
  execFileSync('git', ['init', '-q', '--bare', path.join(dir, 'github')]);
  git(repo, 'remote', 'add', 'origin', path.join(dir, 'github'));
  git(repo, 'push', '-q', 'origin', 'main');
});
const onGithub = () => git(path.join(dir, 'github'), 'branch', '--list', 'autofix/*').trim();
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const commitIn = (cwd: string, file: string, text: string) => {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', 'fix: it');
};

function setup(over: Partial<RepairDeps> = {}) {
  let now = 1_000_000;
  const d = {
    repoRoot: repo,
    workDir: path.join(dir, 'work'),
    runClaude: vi.fn(async (cwd: string, _prompt: string) => {
      commitIn(cwd, 'src/a.ts', 'fixed\n');
      return { text: 'Đã sửa lỗi.', isError: false };
    }),
    tell: vi.fn(async (_t: string) => {}),
    log: vi.fn((_t: string) => {}),
    recentLog: () => 'line from the log',
    secret: (): string | null => 'secret-key-1234567890',
    now: () => now,
  };
  Object.assign(d, over);
  return { d, r: new Repair(d), advance: (ms: number) => (now += ms) };
}

describe('Repair', () => {
  test('Opus works in its own copy; its commits come back as a branch, the running code is untouched', async () => {
    const { d, r } = setup();
    await r.start('config not saved');
    const branch = git(repo, 'branch', '--list', 'autofix/*').trim();
    expect(branch).toMatch(/^autofix\/key-/);
    expect(git(repo, 'log', '-1', '--format=%an %s', branch)).toBe('owner fix: it');
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(repo, 'show', 'HEAD:a.txt')).toBe('one');
    expect(d.runClaude.mock.calls[0]![1]).toContain('config not saved');
    expect(d.tell.mock.calls.at(-1)![0]).toContain(branch);
  });

  test('the fix is pushed to its own branch on GitHub and nothing else is', async () => {
    const { d, r } = setup();
    await r.start('x');
    expect(onGithub()).toMatch(/^autofix\/key-\S+$/);
    expect(d.tell.mock.calls.at(-1)![0]).toContain('Đã đẩy lên GitHub');
  });

  test.each([
    ['holds the key, even in a commit that a later one undoes', (cwd: string) => (commitIn(cwd, 'src/a.ts', 'secret-key-1234567890'), commitIn(cwd, 'src/a.ts', 'clean'))],
    ['touches files outside src', (cwd: string) => commitIn(cwd, '.github/workflows/x.yml', 'on: push')],
  ])('a fix that %s stays on this Mac', async (_name, work) => {
    const { d, r } = setup({ runClaude: vi.fn(async (cwd: string, _p: string) => (work(cwd), { text: 'Xong.', isError: false })) });
    await r.start('x');
    expect(onGithub()).toBe('');
    expect(git(repo, 'branch', '--list', 'autofix/*')).not.toBe('');
    expect(d.tell.mock.calls.at(-1)![0]).toContain('CHƯA đẩy lên GitHub');
  });

  test('older commits that were never pushed keep the fix on this Mac', async () => {
    commitIn(repo, 'src/private.ts', 'not shared yet');
    const { d, r } = setup();
    await r.start('x');
    expect(onGithub()).toBe('');
    expect(d.tell.mock.calls.at(-1)![0]).toContain('CHƯA đẩy lên GitHub');
  });

  test('an unfinished run is not pushed; a failed push still reports the local branch', async () => {
    const a = setup({ runClaude: vi.fn(async (cwd: string, _p: string) => (commitIn(cwd, 'src/a.ts', 'half'), { text: '', isError: true })) });
    await a.r.start('x');
    expect(onGithub()).toBe('');
    git(repo, 'branch', '-D', git(repo, 'branch', '--list', 'autofix/*').trim());
    git(repo, 'remote', 'set-url', 'origin', path.join(dir, 'missing'));
    const b = setup();
    await b.r.start('x');
    expect(b.d.tell.mock.calls.at(-1)![0]).toMatch(/autofix\/key-[\s\S]*CHƯA đẩy lên GitHub/);
  });

  test('no commit: says so, with the diagnosis, and leaves no branch', async () => {
    const { d, r } = setup({ runClaude: vi.fn(async () => ({ text: 'Do Shop Manager, không phải do code.', isError: false })) });
    await r.start('x');
    expect(git(repo, 'branch', '--list', 'autofix/*')).toBe('');
    expect(d.tell.mock.calls.at(-1)![0]).toContain('không phải do code');
  });

  test('never two at once, and at most one a day', async () => {
    const { d, r, advance } = setup();
    await Promise.all([r.start('x'), r.start('x')]);
    advance(3_600_000);
    await r.start('x');
    expect(d.runClaude).toHaveBeenCalledOnce();
    advance(24 * 3_600_000);
    await r.start('x');
    expect(d.runClaude).toHaveBeenCalledTimes(2);
  });

  test('a failed run is reported, never thrown', async () => {
    const { d, r } = setup({ runClaude: vi.fn(async () => { throw new Error('no claude'); }) });
    await expect(r.start('x')).resolves.toBeUndefined();
    expect(d.tell.mock.calls.at(-1)![0]).toContain('⚠️');
  });

  test('the key never reaches the prompt or Telegram', async () => {
    const key = 'secret-key-1234567890';
    const { d, r } = setup({ recentLog: () => `oops ${key}`, runClaude: vi.fn(async (_c: string, _p: string) => ({ text: `mã là ${key}`, isError: false })) });
    await r.start('x');
    expect(JSON.stringify([d.tell.mock.calls, d.runClaude.mock.calls])).not.toContain(key);
  });
});

test('the session is Opus, with no shop tools, no network, no key file and no push', () => {
  const a = repairArgs('/Users/me');
  const at = (f: string) => a[a.indexOf(f) + 1]!;
  expect(at('--model')).toBe('claude-opus-5-5');
  expect(a).toContain('--strict-mcp-config');
  expect(a).not.toContain('--mcp-config');
  expect(at('--permission-mode')).toBe('dontAsk');
  // File tools only inside the copy: a bare "Write" would allow any path on this Mac.
  expect(at('--allowedTools').split(',').filter((t) => !t.startsWith('Bash('))).toEqual(['Read(./**)', 'Edit(./**)']);
  expect(at('--allowedTools')).not.toMatch(/push|Bash\(git \*|Bash,|WebFetch/);
  const s = JSON.parse(at('--settings')) as { sandbox: { enabled: boolean; allowUnsandboxedCommands: boolean; filesystem: { denyRead: string[] }; network: { allowedDomains: string[] } }; permissions: { deny: string[] } };
  expect(s.sandbox).toMatchObject({ enabled: true, allowUnsandboxedCommands: false, network: { allowedDomains: [] } });
  expect(s.sandbox.filesystem.denyRead).toContain('/Users/me/.claude.json');
  expect(s.permissions.deny).toContain('Read(//Users/me/.claude.json)');
});

test('the copy Opus works in is outside every folder it may not read', () => {
  const a = repairArgs('/Users/me');
  const s = JSON.parse(a[a.indexOf('--settings') + 1]!) as { sandbox: { filesystem: { denyRead: string[] } } };
  const work = repairWorkDir('/Users/me');
  expect(s.sandbox.filesystem.denyRead.filter((p) => work === p || work.startsWith(`${p}/`))).toEqual([]);
});
