import type { MenuItemConstructorOptions } from 'electron';
import { expect, test, vi } from 'vitest';
import { appMenuTemplate } from './menu';

const flatten = (items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] =>
  items.flatMap((i) => [i, ...(Array.isArray(i.submenu) ? flatten(i.submenu) : [])]);

function setup() {
  const h = { print: vi.fn(), back: vi.fn(), forward: vi.fn(), reloadShop: vi.fn(), closePopup: vi.fn() };
  const items = flatten(appMenuTemplate(h));
  const click = (accelerator: string) => {
    const item = items.find((i) => i.accelerator === accelerator);
    if (!item?.click) throw new Error(`no item for ${accelerator}`);
    (item.click as () => void)();
  };
  return { h, items, click };
}

test('⌘P prints, ⌘[ and ⌘] go back and forward, ⌘R reloads the shop', () => {
  const { h, click } = setup();
  click('CmdOrCtrl+P');
  expect(h.print).toHaveBeenCalledOnce();
  click('CmdOrCtrl+[');
  expect(h.back).toHaveBeenCalledOnce();
  click('CmdOrCtrl+]');
  expect(h.forward).toHaveBeenCalledOnce();
  click('CmdOrCtrl+R');
  expect(h.reloadShop).toHaveBeenCalledOnce();
});

test('copy and paste work (Edit roles)', () => {
  const roles = setup().items.map((i) => i.role);
  for (const r of ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']) expect(roles).toContain(r);
});

test("⌘R never reloads the app's own UI", () => {
  const roles = setup().items.map((i) => i.role);
  expect(roles).not.toContain('reload');
  expect(roles).not.toContain('forceReload');
});

test('⌘W closes a pop-up window, never the main window (no close role)', () => {
  const { h, items, click } = setup();
  click('CmdOrCtrl+W');
  expect(h.closePopup).toHaveBeenCalledOnce();
  expect(items.map((i) => i.role)).not.toContain('close');
});
