import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test } from './launch';

// Visual tour of Kho, Nhập hàng, Bán sỉ and Sổ quỹ over three fake shops and an invented stock, for design review.
// Run: pnpm exec playwright test test/e2e/business-tour.e2e.ts  → test-results/business/*.png
const shots = path.join(root, 'test-results', 'business');

/** Name, what can be sold, cost, retail price. The first ones are what the fake shops offer. */
const GOODS: [sku: string, name: string, sellable: number, cost: number, price: number][] = [
  ['CD24', 'Chảo chống dính vân đá 24cm', 12, 112_000, 189_000],
  ['CD26', 'Chảo chống dính vân đá 26cm', 8, 128_000, 219_000],
  ['CD28', 'Chảo chống dính vân đá 28cm', 46, 146_000, 249_000],
  ['NI18', 'Nồi inox 3 đáy 18cm', 10, 158_000, 259_000],
  ['NI20', 'Nồi inox 3 đáy 20cm', 2, 176_000, 289_000],
  ['NI24', 'Nồi inox 3 đáy 24cm', 0, 214_000, 349_000],
  ['QS14', 'Quánh inox có vung 14cm', 15, 84_000, 149_000],
  ['QS16', 'Quánh inox có vung 16cm', 9, 96_000, 169_000],
  ['CG30', 'Chảo gang đúc 30cm', 64, 171_000, 299_000],
  ['VK20', 'Vung kính cường lực 20cm', 240, 28_000, 59_000],
  ['VK24', 'Vung kính cường lực 24cm', 186, 33_000, 69_000],
  ['VK26', 'Vung kính cường lực 26cm', 95, 36_000, 75_000],
  ['BN05', 'Bộ nồi inox 5 món', 3, 820_000, 1_290_000],
  ['CS30', 'Chảo sâu lòng chống dính 30cm', 7, 165_000, 299_000],
  ['XH24', 'Xửng hấp inox 24cm', 38, 74_000, 139_000],
  ['XH28', 'Xửng hấp inox 28cm', 21, 92_000, 169_000],
  ['VC01', 'Vá canh inox cán dài', 310, 11_000, 25_000],
  ['SX01', 'Sạn xào gỗ dừa', 128, 9_000, 22_000],
];
const PARTIES = [
  { kind: 'supplier', code: 'NCC1', name: 'Xưởng inox Bình Minh', phone: '0900 000 001', address: 'Khu công nghiệp Mẫu, Hà Nội', debt: 12_500_000 },
  { kind: 'supplier', code: 'NCC2', name: 'Thủy tinh Sao Mai', phone: '0900 000 002', debt: 3_200_000 },
  { kind: 'supplier', code: 'NCC3', name: 'Gang đúc Phú Thịnh', phone: '0900 000 003', debt: 0 },
  { kind: 'customer', code: 'KH1', name: 'Đại lý Hà Anh', phone: '0900 000 011', address: '12 Phố Mẫu, Hà Nội', debt: 3_000_000 },
  { kind: 'customer', code: 'KH2', name: 'Tạp hóa Cô Ba', phone: '0900 000 012', debt: 0 },
  { kind: 'customer', code: 'KH3', name: 'Quán cơm Hương Quê', phone: '0900 000 013', debt: 850_000 },
];

test('visual tour of Kho, Nhập hàng, Bán sỉ and Sổ quỹ', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="welcome"]');
  for (const name of ['Bếp Xinh', 'Gia dụng An Tâm', 'Kho nồi chảo']) {
    await page.getByTestId('add-shop').click();
    await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
    await page.getByLabel('Tên shop').fill(name);
    await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
    await expect(page.getByTestId(`shop-item-${name}`)).toBeVisible();
  }
  /** What was said about the step before is not part of the next page. */
  const dismiss = async () => {
    // By script: while a dialog is open the messages lie behind it.
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-testid="toast-viewport"] button[aria-label="Đóng"]').forEach((b) => b.click()));
    await expect(page.getByTestId('toast-viewport').getByRole('button')).toHaveCount(0);
  };
  const shot = async (name: string, said = false) => {
    if (!said) await dismiss();
    for (const [width, height] of [[1440, 900], [1040, 640]] as const) {
      await page.setViewportSize({ width, height });
      await page.mouse.move(700, height - 1);
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)).length), `${name} scrolls sideways at ${width}`).toBe(0);
      await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  const part = (name: string) => page.getByTestId(`part-${name}`).click();
  const section = (name: RegExp | string) => page.getByRole('radio', { name }).click();

  /** Options also say what someone owes. */
  const pick = async (box: string, name: RegExp) => {
    const select = page.getByRole('combobox', { name: box });
    await select.selectOption((await select.locator('option').filter({ hasText: name }).getAttribute('value'))!);
  };

  // As on the first evening: the stock as the old app had it, and every shop still showing its own number.
  const goods = [
    ...GOODS.map(([sku, name, n, cost, price], i) => ({ sku, barcode: `8935000000${String(i).padStart(2, '0')}`, name, unit: 'Cái', cost, prices: { 'Giá bán lẻ': price, 'Giá bán sỉ': Math.round((price * 0.8) / 1000) * 1000, 'Giá đại lý': Math.round((price * 0.72) / 1000) * 1000 }, sellable: n, onHand: n })),
    { sku: 'BO3', name: 'Bộ 3 nồi inox 18, 20, 24cm', parts: ['NI18', 'NI20', 'NI24'].map((sku) => ({ sku, quantity: 1 })), prices: { 'Giá bán lẻ': 1_290_000 }, sellable: 0, onHand: 0 },
  ];
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'chuyen-kho-')), 'chuyen-kho.json');
  writeFileSync(file, JSON.stringify({ format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: new Date().toISOString(), goods, parties: PARTIES, links: [] }));
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, file);
  await page.getByTestId('tab-overview').click();
  await part('stock');
  await page.getByTestId('transfer-choose').click();
  await expect(page.getByTestId('transfer-dialog')).toBeVisible();
  await shot('01-kho-chuyen-du-lieu');
  await page.getByTestId('transfer-run').click();
  await expect(page.getByTestId('stock-goods-row')).toHaveCount(goods.length);
  await expect(page.getByTestId('toast-viewport').getByRole('status')).toHaveCount(0, { timeout: 15_000 });

  await section(/^Liên kết/);
  await expect(page.getByTestId('match-find')).toBeVisible();
  await shot('02-kho-lien-ket');
  await page.getByTestId('match-find').click();
  await expect(page.getByTestId('match-row').first()).toBeVisible();
  await shot('03-kho-tim-san-pham-khop');
  await page.getByTestId('match-run').click();
  await expect(page.getByTestId('match-dialog')).toHaveCount(0);
  // What fits nothing for certain is left for the owner.
  await expect(page.getByTestId('unlinked-listing')).toHaveCount(6);
  await shot('04-kho-da-lien-ket', true);

  // A few days of trade.
  await page.evaluate(async () => {
    const { stock, trade, cash } = window.shopdesk;
    const id = new Map((await stock.page()).rows.map((r) => [r.sku, r.id]));
    const g = (sku: string) => id.get(sku)!;
    const [suppliers, customers] = [await trade.parties('supplier'), await trade.parties('customer')];
    const party = (code: string) => [...suppliers, ...customers].find((p) => p.code === code)!.id;
    await cash.count('bank', 86_000_000, '');
    await cash.count('cash', 7_450_000, '');
    const buy = (code: string, lines: [string, number, number][], more = {}) => trade.savePurchase({ supplierId: party(code), lines: lines.map(([sku, quantity, price]) => ({ goodsId: g(sku), quantity, price })), ...more });
    await trade.receive(await buy('NCC1', [['NI18', 40, 156_000], ['XH24', 20, 73_000]], { extraCost: 300_000 }), { account: 'bank', amount: 5_000_000 });
    await trade.receive(await buy('NCC2', [['VK20', 200, 27_500], ['VK24', 120, 32_500]], { discount: 200_000 }));
    await buy('NCC1', [['NI24', 60, 212_000], ['NI20', 40, 175_000]]);
    await stock.count(g('SX01'), 125, 'Vỡ 3 cái');
    await cash.add({ account: 'cash', amount: -450_000, note: 'Băng keo, thùng giấy' });
    await cash.move('cash', 3_000_000, 'Nộp vào ngân hàng');
    await stock.count(g('CD24'), 4, '');
    await stock.count(g('CD26'), 0, 'Kiểm lại');
    await trade.startCount();
    const count = (await trade.counts()).find((c) => !c.doneAt)!;
    for (const [sku, n] of [['NI18', 50], ['VK20', 438], ['CG30', 64]] as const) await trade.putCount(count.id, g(sku), n);
  });

  await section('Tồn kho');
  await expect(page.getByRole('radio', { name: 'Cần sửa trên sàn 6' })).toBeVisible();
  await expect(page.getByTestId('stock-goods-row').filter({ hasText: 'CD26' })).toContainText('đã hết');
  await shot('05-kho-ton-kho');
  await page.getByRole('button', { name: /Nồi inox 3 đáy 18cm/ }).click();
  await expect(page.getByTestId('stock-history')).toBeVisible();
  await shot('06-kho-mot-ma-hang');
  await page.keyboard.press('Escape');
  await section(/^Cần sửa/);
  await shot('07-kho-can-sua-tren-san');
  await section('Kiểm kho');
  await shot('08-kho-kiem-kho');
  await section('Hàng hoàn');
  await shot('09-kho-hang-hoan');
  await part('purchases');
  await shot('10-nhap-hang');
  await page.getByTestId('purchase-add').click();
  await shot('11-nhap-hang-phieu-moi');
  await page.keyboard.press('Escape');
  await section('Nhà cung cấp');
  await shot('12-nha-cung-cap');
  await page.getByRole('button', { name: /Bình Minh/ }).click();
  await expect(page.getByTestId('party-entries')).toBeVisible();
  await shot('13-mot-nha-cung-cap');
  await page.keyboard.press('Escape');

  await part('wholesale');
  await page.getByTestId('wholesale-add').click();
  await pick('Khách hàng', /Đại lý Hà Anh/);
  await page.getByRole('combobox', { name: 'Bảng giá' }).selectOption({ label: 'Giá bán sỉ' });
  for (const [find, n] of [['VK20', '30'], ['XH24', '6'], ['CG30', '10']] as const) {
    await page.getByRole('combobox', { name: 'Thêm hàng' }).fill(find);
    await page.keyboard.press('Enter');
    await page.getByLabel(/^Số lượng/).last().fill(n);
  }
  await page.getByLabel('Khách trả ngay').fill('2tr');
  await page.getByLabel(/^Chưa giao/).check();
  await page.getByRole('combobox', { name: 'Khách hàng' }).scrollIntoViewIfNeeded();
  await shot('14-ban-si-don-moi');
  await page.getByTestId('wholesale-dialog').getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByTestId('sale-drawer')).toBeVisible();
  await shot('15-ban-si-mot-don');
  await page.keyboard.press('Escape');
  await page.getByTestId('wholesale-add').click();
  await pick('Khách hàng', /Tạp hóa Cô Ba/);
  await page.getByRole('combobox', { name: 'Thêm hàng' }).fill('VC01');
  await page.keyboard.press('Enter');
  await page.getByLabel(/^Số lượng/).last().fill('20');
  await page.getByTestId('wholesale-dialog').getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByTestId('sale-drawer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wholesale-row')).toHaveCount(2);
  await shot('16-ban-si');
  await section('Khách hàng');
  await shot('17-khach-hang');
  await section('Bảng giá');
  await shot('18-bang-gia');
  await part('money');
  await section('Sổ quỹ');
  await expect(page.getByTestId('balance-cash')).toBeVisible();
  await shot('19-so-quy');
  await part('today');
  await expect(page.getByTestId('overview-revenue')).toContainText('₫');
  await shot('00-hom-nay');
  await app.close();
});
