import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';

// Real git, ditto and zsh: a few seconds on a busy Mac.
vi.setConfig({ testTimeout: 30_000 });

const scripts = path.resolve(__dirname, '../scripts');
let dir: string;
let env: NodeJS.ProcessEnv;

function fakeApp(file: string, version: string): string {
  mkdirSync(path.join(file, 'Contents'), { recursive: true });
  writeFileSync(path.join(file, 'Contents/version'), version);
  return file;
}
const versionOf = (app: string) => readFileSync(path.join(app, 'Contents/version'), 'utf8');
function command(name: string, body: string): string {
  const file = path.join(dir, 'bin', name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/zsh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}
const opened = () => (existsSync(path.join(dir, 'opened')) ? readFileSync(path.join(dir, 'opened'), 'utf8').trim() : '');

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-scripts-'));
  env = { ...process.env, SHOPDESK_HOME: path.join(dir, 'home'), SHOPDESK_OPEN: command('open-app', `print -r -- "$1" >> "${dir}/opened"`) };
});

describe('swap-app.sh', () => {
  const swap = (args: string[], extra: NodeJS.ProcessEnv = {}) => spawnSync(path.join(scripts, 'swap-app.sh'), args, { env: { ...env, ...extra }, encoding: 'utf8' });

  test('replaces the installed app, keeps the old one and opens the new one once', () => {
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    const installed = fakeApp(path.join(dir, 'Applications/ShopDesk.app'), 'old');
    expect(swap([next, installed]).status).toBe(0);
    expect(versionOf(installed)).toBe('new');
    expect(versionOf(path.join(dir, 'home/previous/ShopDesk.app'))).toBe('old');
    expect(opened()).toBe(installed);
  });

  test('a first install needs no old app', () => {
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    const installed = path.join(dir, 'Applications/ShopDesk.app');
    expect(swap([next, installed]).status).toBe(0);
    expect(versionOf(installed)).toBe('new');
  });

  test('waits for ShopDesk to quit', async () => {
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    const installed = fakeApp(path.join(dir, 'Applications/ShopDesk.app'), 'old');
    const app = spawn('sleep', ['1']);
    const run = spawn(path.join(scripts, 'swap-app.sh'), [next, installed, String(app.pid)], { env });
    const done = new Promise((r) => run.on('exit', r));
    await new Promise((r) => setTimeout(r, 400));
    expect(versionOf(installed)).toBe('old');
    expect(await done).toBe(0);
    expect(versionOf(installed)).toBe('new');
  });

  test('changes nothing while ShopDesk stays open', () => {
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    const installed = fakeApp(path.join(dir, 'Applications/ShopDesk.app'), 'old');
    expect(swap([next, installed, String(process.pid)], { SHOPDESK_WAIT: '1' }).status).toBe(3);
    expect(versionOf(installed)).toBe('old');
    expect(opened()).toBe('');
  });

  test('puts the old app back when the new one cannot be copied', () => {
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    const installed = fakeApp(path.join(dir, 'Applications/ShopDesk.app'), 'old');
    command('ditto', `[[ "$1" == *next* ]] && { mkdir -p "$2/Contents"; exit 1; }\nexec /usr/bin/ditto "$@"`);
    expect(swap([next, installed], { PATH: `${path.join(dir, 'bin')}:${process.env.PATH}` }).status).toBe(5);
    expect(versionOf(installed)).toBe('old');
    expect(opened()).toBe(installed);
  });
});

describe('app-build.sh', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();
  let repo: string;
  const build = (extra: NodeJS.ProcessEnv = {}, args: string[] = []) => spawnSync(path.join(scripts, 'app-build.sh'), args, { env: { ...env, SHOPDESK_SOURCE_URL: repo, PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`, ...extra }, encoding: 'utf8' });
  const release = (version: string) => {
    writeFileSync(path.join(repo, 'version'), version);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', version);
    return git(repo, 'rev-parse', 'HEAD');
  };

  beforeEach(() => {
    repo = path.join(dir, 'repo');
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    // Stand-ins for the slow parts: `pnpm package` makes an app out of the checked-out version.
    command('pnpm', `print -r -- "$*" >> "${dir}/pnpm"
if [[ "$1" == package ]]; then
  [[ "$(cat version)" == broken ]] && exit 1
  mkdir -p out/x/ShopDesk.app/Contents node_modules/.bin && cp version out/x/ShopDesk.app/Contents/version
  print '#!/bin/zsh' > node_modules/.bin/electron; chmod +x node_modules/.bin/electron
fi`);
    command('codesign', 'exit 0');
  });

  test('clones main, builds it and says where the app is; the next run picks up new commits', () => {
    const first = release('1');
    const a = build();
    const app = path.join(dir, 'home/next/ShopDesk.app');
    expect(a.stdout.split('\n').filter((l) => /^(STEP|READY)/.test(l))).toEqual(['STEP fetch', 'STEP install', 'STEP package', 'STEP check', `READY ${first} ${app}`]);
    expect(versionOf(app).trim()).toBe('1');
    expect(readFileSync(path.join(dir, 'pnpm'), 'utf8')).toBe('install --frozen-lockfile\npackage\n');

    const second = release('2');
    expect(build().stdout).toContain(`READY ${second} ${app}`);
    expect(versionOf(app).trim()).toBe('2');
  });

  test('builds the commit it is given, not a newer one', () => {
    const passed = release('1');
    release('2');
    const app = path.join(dir, 'home/next/ShopDesk.app');
    for (let i = 0; i < 2; i++) {
      expect(build({}, [passed]).stdout).toContain(`READY ${passed} ${app}`); // a new clone, then the kept one
      expect(versionOf(app).trim()).toBe('1');
    }
  });

  test('refuses a commit that is not in main', () => {
    release('1');
    git(repo, 'switch', '-qc', 'other');
    const other = release('2');
    git(repo, 'switch', '-q', 'main');
    for (const commit of [other, 'main', 'f'.repeat(40)]) {
      const r = build({}, [commit]);
      expect(r.status).toBe(6);
      expect(r.stdout).not.toContain('READY');
    }
  });

  test('a build that fails says so and is never ready', () => {
    release('broken');
    const r = build();
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain('READY');
    release('3');
    expect(build().status).toBe(0); // the lock is gone
  });

  test('only one build at a time, and a lock left by a crash is ignored', () => {
    release('1');
    const lock = path.join(dir, 'home/build.lock');
    mkdirSync(lock, { recursive: true });
    writeFileSync(path.join(lock, 'pid'), String(process.pid));
    expect(build().status).toBe(4);
    writeFileSync(path.join(lock, 'pid'), '999999');
    expect(build().status).toBe(0);
  });
});

describe('app-install.sh', () => {
  const sql = (file: string, statement: string) => execFileSync('/usr/bin/sqlite3', [file, statement], { encoding: 'utf8' }).trim();
  let data: string;
  let installed: string;
  // The real script next to a stand-in build, so nothing is fetched or packaged.
  const install = () => {
    const here = path.join(dir, 'scripts');
    mkdirSync(here, { recursive: true });
    for (const f of ['app-install.sh', 'swap-app.sh']) copyFileSync(path.join(scripts, f), path.join(here, f));
    const next = fakeApp(path.join(dir, 'next/ShopDesk.app'), 'new');
    writeFileSync(path.join(here, 'app-build.sh'), `#!/bin/zsh\nprint "READY ${'c'.repeat(40)} ${next}"\n`);
    chmodSync(path.join(here, 'app-build.sh'), 0o755);
    return spawnSync(path.join(here, 'app-install.sh'), [], { env: { ...env, SHOPDESK_INSTALLED: installed, SHOPDESK_DATA: data }, encoding: 'utf8' });
  };
  const copies = () => readdirSync(path.join(data, 'backups')).sort();

  beforeEach(() => {
    data = path.join(dir, 'Application Support/ShopDesk');
    installed = path.join(dir, 'Applications/ShopDesk.app');
  });

  test('a first install has no data to copy', () => {
    expect(install().status).toBe(0);
    expect(versionOf(installed)).toBe('new');
    expect(existsSync(data)).toBe(false);
  });

  test('copies the database before replacing the app, keeping the newest three', () => {
    fakeApp(installed, 'old');
    mkdirSync(path.join(data, 'backups'), { recursive: true });
    for (const day of ['01', '02', '03']) writeFileSync(path.join(data, `backups/shopdesk-202612${day}T000000-aaaaaaa.sqlite`), '');
    sql(path.join(data, 'shopdesk.sqlite'), "CREATE TABLE t (v); INSERT INTO t VALUES ('kept')");
    expect(install().status).toBe(0);
    expect(versionOf(installed)).toBe('new');
    expect(copies()).toHaveLength(3);
    expect(copies()[0]).toContain('20261202');
    expect(sql(path.join(data, 'backups', copies()[2]!), 'SELECT v FROM t')).toBe('kept');
  });

  test('changes nothing when the database cannot be copied', () => {
    fakeApp(installed, 'old');
    mkdirSync(data, { recursive: true });
    writeFileSync(path.join(data, 'shopdesk.sqlite'), 'not a database, '.repeat(100));
    expect(install().status).not.toBe(0);
    expect(versionOf(installed)).toBe('old');
    expect(copies()).toEqual([]);
  });
});
