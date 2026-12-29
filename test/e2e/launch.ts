import { _electron as electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { prepareProfile, shopManagerTraces } from './profile';

export { expect };
export type { ElectronApplication, Page };

export const root = path.resolve(__dirname, '../..');

/** What fits ShopDesk's normal window. Without it a small screen (GitHub's) opens it at its minimum size, where panels fold away. */
const VIEWPORT = { width: 1400, height: 872 };

/** ShopDesk's own window. Not `firstWindow()`: with a shop to open, the shop's page can be there first. */
async function ownWindow(app: ElectronApplication): Promise<Page> {
  const find = () => app.context().pages().find((p) => /^file:.*\/main_window\/index\.html$/.test(p.url()));
  await expect.poll(() => find() !== undefined, { message: "ShopDesk's own window opens", timeout: 30_000 }).toBe(true);
  return find()!;
}

interface Launched {
  app: ElectronApplication;
  page: Page;
  userData: string;
}

/**
 * Starts ShopDesk with extra environment variables, on a new profile, or on `userData` to start it again.
 * `preload` is a script that runs in the main process before ShopDesk's own code.
 */
export type Launch = (env?: Record<string, string>, userData?: string, preload?: string) => Promise<Launched>;

/**
 * Every e2e test starts the app through this `launch` (lint-enforced): it keeps the test away from the
 * real ShopManager app on this Mac, and fails the test if one of its profiles reached it anyway.
 */
export const test = base.extend<{ launch: Launch }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires the destructuring
  launch: async ({}, use, info) => {
    const profiles = new Set<string>();
    const output: string[] = [];
    await use(async (env = {}, dir, preload) => {
      const userData = prepareProfile(dir);
      const app = await electron.launch({ args: [...(preload ? ['-r', preload] : []), root], cwd: root, env: { ...process.env, ...env, SHOPDESK_USER_DATA: userData } as Record<string, string> });
      profiles.add(userData);
      for (const stream of [app.process().stdout, app.process().stderr]) stream?.on('data', (b: Buffer) => output.push(b.toString()));
      const page = await ownWindow(app);
      await page.waitForSelector('[data-testid="shop-rail"]');
      await page.setViewportSize(VIEWPORT);
      return { app, page, userData };
    });
    if (info.status !== info.expectedStatus) {
      const logs = [...profiles].map((p) => path.join(p, 'logs', 'shopdesk.log')).filter((f) => existsSync(f));
      console.log(['--- ShopDesk output', ...output, ...logs.map((f) => readFileSync(f, 'utf8'))].join('\n'));
    }
    for (const p of profiles) expect(shopManagerTraces(p), `${p} reached the real ShopManager`).toEqual([]);
  },
});
