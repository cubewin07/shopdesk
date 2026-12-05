// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { Handbook, HandbookProposal, ShopDeskApi } from '../../../shared/ipc';
import { HandbooksView } from './HandbooksView';

afterEach(cleanup);

const shop = { id: 's1', platform: 'shopee', displayName: 'Shop Hà', mode: 'auto' } as Shop;

function mount(opts: { proposals?: HandbookProposal[] } = {}) {
  const docs = new Map<string, Handbook>([['global', { scope: 'global', content: 'Dạ … ạ', version: 3, updatedAt: '2026-12-05T10:00:00Z' }]]);
  const api = {
    get: vi.fn(async (scope: string) => docs.get(scope) ?? { scope, content: '', version: 0, updatedAt: null }),
    save: vi.fn(async (scope: string, content: string) => {
      const version = (docs.get(scope)?.version ?? 0) + 1;
      docs.set(scope, { scope: scope as Handbook['scope'], content, version, updatedAt: null });
      return version;
    }),
    proposals: vi.fn(async () => opts.proposals ?? []),
    decide: vi.fn(async () => {}),
  };
  window.shopdesk = { handbooks: api, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<HandbooksView shops={[shop]} />);
  return api;
}

test('lists global, the platforms in use and each shop', async () => {
  mount();
  expect(await screen.findByTestId('handbook-scope-global')).toBeTruthy();
  expect(screen.getByTestId('handbook-scope-platform:shopee').textContent).toContain('Shopee');
  expect(screen.getByTestId('handbook-scope-shop:s1').textContent).toContain('Shop Hà');
  expect(screen.queryByTestId('handbook-scope-platform:tiktok')).toBeNull();
});

test('edits and saves the selected scope, showing the new version', async () => {
  const api = mount();
  const editor = (await screen.findByDisplayValue('Dạ … ạ')) as HTMLTextAreaElement;
  expect(screen.getByTestId('handbook-version').textContent).toContain('3');
  expect((screen.getByTestId('handbook-save') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(editor, { target: { value: 'Dạ … ạ\n\nKhông gửi số điện thoại' } });
  await act(async () => fireEvent.click(screen.getByTestId('handbook-save')));
  expect(api.save).toHaveBeenCalledWith('global', 'Dạ … ạ\n\nKhông gửi số điện thoại');
  expect(screen.getByTestId('handbook-version').textContent).toContain('4');
});

test('switching scope with unsaved changes asks first', async () => {
  const api = mount();
  fireEvent.change(await screen.findByDisplayValue('Dạ … ạ'), { target: { value: 'đổi' } });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByTestId('handbook-scope-shop:s1'));
  expect(confirm).toHaveBeenCalled();
  expect(api.get).not.toHaveBeenCalledWith('shop:s1');
  confirm.mockReturnValue(true);
  await act(async () => fireEvent.click(screen.getByTestId('handbook-scope-shop:s1')));
  expect(api.get).toHaveBeenCalledWith('shop:s1');
  confirm.mockRestore();
});

test('accepting a proposal applies it and reloads the editor', async () => {
  const api = mount({ proposals: [{ id: 'p1', scope: 'global', text: 'Ship 2-3 ngày', reason: 'khách hay hỏi', createdAt: '2026-12-05T10:00:00Z' }] });
  const card = await screen.findByTestId('proposal-p1');
  expect(card.textContent).toContain('Ship 2-3 ngày');
  expect(card.textContent).toContain('khách hay hỏi');
  await act(async () => fireEvent.click(screen.getByTestId('proposal-accept-p1')));
  expect(api.decide).toHaveBeenCalledWith('p1', true);
  expect(api.get.mock.calls.filter(([s]) => s === 'global').length).toBeGreaterThan(1);
});

test('rejecting a proposal', async () => {
  const api = mount({ proposals: [{ id: 'p1', scope: 'global', text: 'x', reason: 'y', createdAt: '2026-12-05T10:00:00Z' }] });
  const reject = await screen.findByTestId('proposal-reject-p1');
  await act(async () => fireEvent.click(reject));
  expect(api.decide).toHaveBeenCalledWith('p1', false);
});
