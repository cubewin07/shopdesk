import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { withNewKey } from './key-update';

const run = (cmd: string, args: string[], input?: string): Promise<string> =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(out));
    child.stdin.end(input ?? '');
  });

/** Read only after the owner clicks "Đã copy". */
export const readClipboard = (): Promise<string> => run('/usr/bin/pbpaste', []);

export async function clearClipboard(key: string): Promise<void> {
  if ((await readClipboard()).includes(key)) await run('/usr/bin/pbcopy', [], '');
}

const SCRIPT = `on run argv
  set r to display dialog (item 1 of argv) with title "ShopDesk: mã AutoShopee" buttons {"Để sau", "Đã copy"} default button "Đã copy" with icon caution giving up after (item 2 of argv as integer)
  if gave up of r then return "timeout"
  return button returned of r
end run`;

const STEPS = 'Shop Manager đã đổi mã nên bot đang tạm dừng.\n\n1. Mở Shop Manager → Menu chức năng → AI → MCP Server.\n2. Copy mã xác thực, hoặc cả dòng lệnh "claude mcp add…".\n3. Quay lại đây và bấm "Đã copy".\n\nMã được lưu trên máy này và không gửi đi đâu.';

/** The window that asks for the key. It never shows the key. */
export function askForKey(giveUpSeconds = 3600): { ask(problem?: string): Promise<'copied' | 'later' | 'timeout' | 'closed'>; close(): void } {
  let open: ChildProcess | null = null;
  return {
    ask: (problem) =>
      new Promise((resolve) => {
        const child = spawn('/usr/bin/osascript', ['-e', SCRIPT, problem ? `⚠️ ${problem}\n\n${STEPS}` : STEPS, String(giveUpSeconds)], { stdio: ['ignore', 'pipe', 'ignore'] });
        open = child;
        let out = '';
        child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
        child.on('error', () => resolve('closed'));
        child.on('close', () => {
          open = null;
          const answer = out.trim();
          resolve(answer === 'Đã copy' ? 'copied' : answer === 'Để sau' ? 'later' : answer === 'timeout' ? 'timeout' : 'closed');
        });
      }),
    close: () => void open?.kill(),
  };
}

/** Rewrites the config in one step (a half-written file can't happen), keeping its permissions. */
export function saveKey(file: string, url: string, key: string): void {
  const real = realpathSync(file);
  const tmp = `${real}.shopdesk-${process.pid}`;
  try {
    writeFileSync(tmp, withNewKey(readFileSync(real, 'utf8'), url, key), { mode: statSync(real).mode & 0o777, flag: 'wx' });
    renameSync(tmp, real);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
