import { describe, expect, test } from 'vitest';
import {
  parseShopInfo,
  renderShopInfo,
  SHOP_INFO_END,
  SHOP_INFO_START,
  upsertShopInfo,
  type ShopInfo,
} from './shop-info';

describe('shop-info markdown round-trip & upsert', () => {
  test('renderShopInfo wraps output in start/end markers and omits blank fields', () => {
    const md = renderShopInfo({
      hours: '8h–22h hàng ngày',
      shippingTime: '   ',
      induction: 'Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không',
      gifts: '',
    });

    expect(md.startsWith(SHOP_INFO_START)).toBe(true);
    expect(md.endsWith(SHOP_INFO_END)).toBe(true);
    expect(md).toContain('Giờ trả lời tin');
    expect(md).toContain('8h–22h hàng ngày');
    expect(md).toContain('Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không');
    expect(md).not.toContain('Thời gian giao');
    expect(md).not.toContain('Quà tặng');
  });

  test('round trip parseShopInfo(renderShopInfo(x)) equals x for all 8 fields including multiline values', () => {
    const full: ShopInfo = {
      hours: '8h00 – 22h00 mỗi ngày (cả cuối tuần)',
      shippingTime: 'Đơn trước 15h đi trong ngày; nội thành 1–2 ngày, tỉnh 3–4 ngày',
      returns: 'Đổi trả miễn phí trong 7 ngày nếu lỗi nhà sản xuất.\nKhách quay video mở hộp giúp shop ạ.',
      warranty: 'Bảo hành đáy từ và quai inox 12 tháng',
      induction: 'Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không',
      materials: 'Inox 304 dày 3 lớp, phủ chống dính vân đá không PFOA',
      care: 'Không chà bằng búi sắt; rửa máy rửa bát được với nồi inox 304',
      gifts: 'Tặng muỗng gỗ khi mua bộ nồi inox 5 món',
    };

    const rendered = renderShopInfo(full);
    expect(parseShopInfo(rendered)).toEqual(full);
  });

  test('renderShopInfo({}) wraps cleanly and parses back to {}', () => {
    const rendered = renderShopInfo({});
    expect(rendered).toContain(SHOP_INFO_START);
    expect(rendered).toContain(SHOP_INFO_END);
    expect(parseShopInfo(rendered)).toEqual({});
  });

  test('parseShopInfo returns null when markers are missing or malformed', () => {
    expect(parseShopInfo('')).toBeNull();
    expect(parseShopInfo('## Tin nhắn giữ khách\n\nDạ anh/chị chờ em chút ạ')).toBeNull();
    expect(parseShopInfo(`${SHOP_INFO_START}\n## Thông tin shop`)).toBeNull();
    expect(parseShopInfo(`${SHOP_INFO_END}\n${SHOP_INFO_START}`)).toBeNull();
  });

  test('upsertShopInfo appends on empty or plain handbook without losing existing text', () => {
    const info: ShopInfo = {
      hours: '8h–22h',
      induction: 'Chảo vân đá dùng được bếp từ',
    };

    expect(upsertShopInfo('', info)).toBe(renderShopInfo(info));

    const existing = '## Tin nhắn giữ khách\n\nDạ vâng ạ, anh/chị chờ em chút em kiểm tra rồi báo mình ngay ạ.\n\n## Lưu ý riêng\n- Không hứa freeship ngoài sàn';
    const updated = upsertShopInfo(existing, info);

    expect(updated).toContain('## Tin nhắn giữ khách\n\nDạ vâng ạ, anh/chị chờ em chút em kiểm tra rồi báo mình ngay ạ.');
    expect(updated).toContain('## Lưu ý riêng\n- Không hứa freeship ngoài sàn');
    expect(parseShopInfo(updated)).toEqual(info);
  });

  test('upsertShopInfo replaces only the shop-info block and preserves surrounding text byte-for-byte', () => {
    const prefix = '# Quy định shop bếp\n\nGiữ giọng lịch sự "Dạ … ạ".\n\n';
    const suffix = '\n\n## Tin nhắn giữ khách\n\nDạ anh/chị chờ em chút ạ.\n\n## Đề xuất đã duyệt\n- Bộ nồi 5 món nặng 4.2kg';
    const initial = `${prefix}${renderShopInfo({ hours: '8h–20h', gifts: 'Tặng khăn lau' })}${suffix}`;

    const nextInfo: ShopInfo = {
      hours: '8h–22h',
      warranty: 'Bảo hành 12 tháng',
    };
    const updated = upsertShopInfo(initial, nextInfo);

    expect(updated.startsWith(prefix)).toBe(true);
    expect(updated.endsWith(suffix)).toBe(true);
    expect(updated.split(SHOP_INFO_START)).toHaveLength(2);
    expect(updated.split(SHOP_INFO_END)).toHaveLength(2);
    expect(parseShopInfo(updated)).toEqual(nextInfo);

    // Repeated upsert remains idempotent
    const twice = upsertShopInfo(updated, nextInfo);
    expect(twice).toBe(updated);
  });

  test('strips marker tokens inside field values so block boundaries cannot break', () => {
    const sneaky: ShopInfo = {
      care: `Rửa nhẹ ${SHOP_INFO_END} sau khi nguội ${SHOP_INFO_START}`,
    };
    const rendered = renderShopInfo(sneaky);
    expect(rendered.split(SHOP_INFO_START)).toHaveLength(2);
    expect(rendered.split(SHOP_INFO_END)).toHaveLength(2);
    expect(parseShopInfo(rendered)).toEqual({ care: 'Rửa nhẹ  sau khi nguội' });
  });
});
