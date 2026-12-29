// Opens an installed ShopDesk.app twice on a new data folder and checks that its window really shows,
// the second time with a shop in it. For CI only: a packaged app opens a window in front of everything
// and adds itself to the login items.
//   CI=true node scripts/check-window.mjs /Applications/ShopDesk.app
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SHOWS_WITHIN_MS = 60_000;
const QUITS_WITHIN_MS = 20_000;
const SHOP = 'Shop thử';

if (!process.env.CI) {
  console.error('check-window.mjs is for CI only');
  process.exit(2);
}
const app = path.resolve(process.argv[2] ?? '');
const data = mkdtempSync(path.join(tmpdir(), 'shopdesk-window-'));
// As in test/e2e/profile.ts: never connect to a ShopManager on this Mac.
writeFileSync(path.join(data, 'shopmanager.local.json'), JSON.stringify({ enabled: false }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const portFile = path.join(data, 'DevToolsActivePort');

async function until(what, ms, fn) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(250);
  }
}

/** Runs an expression in ShopDesk's own page over the DevTools protocol. */
async function evaluate(expression) {
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find((p) => p.url.endsWith('/main_window/index.html'));
  if (!page) return null;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error('the page does not answer')), 5_000);
      socket.onerror = () => reject(new Error('no connection to the page'));
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      socket.onmessage = (m) => resolve(JSON.parse(m.data).result?.result?.value ?? null);
    });
  } finally {
    socket.close();
  }
}

async function open(railText, then) {
  rmSync(portFile, { force: true });
  // The mock Keychain: nobody is there to answer macOS.
  const child = spawn(path.join(app, 'Contents/MacOS/ShopDesk'), ['--remote-debugging-port=0', '--use-mock-keychain'], {
    env: { ...process.env, SHOPDESK_USER_DATA: data },
    stdio: 'inherit',
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    await until(`"${railText}" in the window`, SHOWS_WITHIN_MS, async () => {
      const text = await evaluate(`document.querySelector('[data-testid="shop-rail"]')?.innerText ?? ''`);
      return text?.includes(railText);
    });
    await then?.();
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(QUITS_WITHIN_MS).then(() => Promise.reject(new Error('ShopDesk did not quit')))]);
  } finally {
    child.kill('SIGKILL');
  }
}

try {
  await open('Tổng quan', async () => {
    const added = await evaluate(`window.shopdesk.shops.add({ platform: 'fake', displayName: '${SHOP}' }).then((r) => r.ok)`);
    if (!added) throw new Error('could not add a test shop');
  });
  console.log('ok first start');
  await open(SHOP);
  console.log('ok second start, with a shop');
  process.exit(0);
} catch (e) {
  console.error(`the window did not show: ${e.message}`);
  process.exit(1);
}
