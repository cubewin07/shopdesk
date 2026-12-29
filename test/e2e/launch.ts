import { _electron as electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';
import path from 'node:path';
import { prepareProfile, shopManagerTraces } from './profile';

export { expect };
export type { ElectronApplication, Page };

export const root = path.resolve(__dirname, '../..');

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
  launch: async ({}, use) => {
    const profiles = new Set<string>();
    await use(async (env = {}, dir, preload) => {
      const userData = prepareProfile(dir);
      const app = await electron.launch({ args: [...(preload ? ['-r', preload] : []), root], cwd: root, env: { ...process.env, ...env, SHOPDESK_USER_DATA: userData } as Record<string, string> });
      profiles.add(userData);
      const page = await app.firstWindow();
      await page.waitForSelector('[data-testid="shop-rail"]');
      return { app, page, userData };
    });
    for (const p of profiles) expect(shopManagerTraces(p), `${p} reached the real ShopManager`).toEqual([]);
  },
});
