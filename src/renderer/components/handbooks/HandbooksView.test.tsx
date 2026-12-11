// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { Handbook, HandbookProposal, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { HandbooksView } from './HandbooksView';
import { SHOP_INFO_END, SHOP_INFO_START } from './shop-info';

afterEach(cleanup);

const shop = { id: 's1', platform: 'shopee', displayName: 'Shop Hà', mode: 'auto' } as Shop;

function mount(opts: { proposals?: HandbookProposal[]; initialDocs?: Record<string, Partial<Handbook>> } = {}) {
  const docs = new Map<string, Handbook>([
    ['global', { scope: 'global', content: 'Dạ … ạ', version: 3, updatedAt: '2026-12-05T10:00:00Z' }],
  ]);
  for (const [scope, partial] of Object.entries(opts.initialDocs ?? {})) {
    docs.set(scope, {
      scope: scope as Handbook['scope'],
      content: partial.content ?? '',
      version: partial.version ?? 1,
      updatedAt: partial.updatedAt ?? '2026-12-05T10:00:00Z',
    });
  }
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
  render(
    <ToastProvider>
      <HandbooksView shops={[shop]} />
    </ToastProvider>,
  );
  return api;
}

test('lists global, the platforms in use and each shop', async () => {
  mount();
  expect(await screen.findByTestId('handbook-scope-global')).toBeTruthy();
  expect(screen.getByTestId('handbook-scope-platform:shopee').textContent).toContain('Shopee');
  expect(screen.getByTestId('handbook-scope-shop:s1').textContent).toContain('Shop Hà');
  expect(screen.queryByTestId('handbook-scope-platform:tiktok')).toBeNull();
  expect(screen.queryByRole('radio', { name: 'Thông tin shop' })).toBeNull();
});

test('edits and saves the selected scope, showing the new version and toast', async () => {
  const api = mount();
  const editor = (await screen.findByDisplayValue('Dạ … ạ')) as HTMLTextAreaElement;
  expect(screen.getByTestId('handbook-version').textContent).toContain('3');
  expect((screen.getByTestId('handbook-save') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(editor, { target: { value: 'Dạ … ạ\n\nKhông gửi số điện thoại' } });
  await act(async () => fireEvent.click(screen.getByTestId('handbook-save')));
  expect(api.save).toHaveBeenCalledWith('global', 'Dạ … ạ\n\nKhông gửi số điện thoại');
  expect(screen.getByTestId('handbook-version').textContent).toContain('4');
  expect(screen.getByRole('status').textContent).toContain('Đã lưu sổ tay');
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

test('shop scope without shop-info block defaults to Thông tin shop form, preserves extra markdown on save, and shows toast', async () => {
  const existingNote = '## Tin nhắn giữ khách\n\nDạ anh/chị chờ em chút ạ';
  const api = mount({
    initialDocs: {
      'shop:s1': { content: existingNote, version: 2 },
    },
  });

  await screen.findByTestId('handbook-scope-shop:s1');
  await act(async () => fireEvent.click(screen.getByTestId('handbook-scope-shop:s1')));

  expect(screen.getByTestId('shop-info-form')).toBeTruthy();
  expect(screen.getByText('Điền một lần để Claude trả lời đúng về shop')).toBeTruthy();

  fireEvent.change(screen.getByTestId('shop-info-induction'), {
    target: { value: 'Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không' },
  });
  fireEvent.change(screen.getByTestId('shop-info-hours'), { target: { value: '8h–22h' } });

  await act(async () => fireEvent.click(screen.getByTestId('handbook-save')));

  expect(api.save).toHaveBeenCalledTimes(1);
  const [savedScope, savedContent] = api.save.mock.calls[0] as [string, string];
  expect(savedScope).toBe('shop:s1');
  expect(savedContent).toContain(existingNote);
  expect(savedContent).toContain(SHOP_INFO_START);
  expect(savedContent).toContain(SHOP_INFO_END);
  expect(savedContent).toContain('Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không');
  expect(savedContent).not.toContain('Quà tặng');
  expect(screen.getByRole('status').textContent).toContain('Đã lưu thông tin shop');
});

test('switching between Thông tin shop and Markdown keeps unsaved edits synchronized', async () => {
  mount();
  await screen.findByTestId('handbook-scope-shop:s1');
  await act(async () => fireEvent.click(screen.getByTestId('handbook-scope-shop:s1')));

  fireEvent.change(screen.getByTestId('shop-info-hours'), { target: { value: '9h–21h' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Markdown' }));

  const editor = screen.getByTestId('handbook-editor') as HTMLTextAreaElement;
  expect(editor.value).toContain('9h–21h');

  fireEvent.change(editor, { target: { value: editor.value.replace('9h–21h', '8h–23h') } });
  fireEvent.click(screen.getByRole('radio', { name: 'Thông tin shop' }));
  expect((screen.getByTestId('shop-info-hours') as HTMLInputElement).value).toBe('8h–23h');
});

test('Xem trước toggles formatted preview on both global and shop scopes', async () => {
  mount({
    initialDocs: {
      global: { content: '# Quy định\n\n- Giữ thái độ **lịch sự**', version: 1 },
    },
  });

  await screen.findByTestId('handbook-editor');
  fireEvent.click(screen.getByRole('radio', { name: 'Xem trước' }));

  const preview = screen.getByTestId('handbook-preview');
  expect(preview.querySelector('h1')?.textContent).toBe('Quy định');
  expect(preview.querySelector('strong')?.textContent).toBe('lịch sự');

  fireEvent.click(screen.getByRole('radio', { name: 'Markdown' }));
  expect(screen.getByTestId('handbook-editor')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByTestId('handbook-scope-shop:s1')));
  fireEvent.change(screen.getByTestId('shop-info-induction'), {
    target: { value: 'Nồi inox 3 đáy dùng được bếp từ' },
  });
  fireEvent.click(screen.getByRole('radio', { name: 'Xem trước' }));
  const shopPreview = screen.getByTestId('handbook-preview');
  expect(shopPreview.querySelector('h2')?.textContent).toBe('Thông tin shop');
  expect(shopPreview.textContent).toContain('Nồi inox 3 đáy dùng được bếp từ');
});
