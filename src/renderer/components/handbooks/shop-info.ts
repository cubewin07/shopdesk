export interface ShopInfo {
  hours?: string;
  shippingTime?: string;
  returns?: string;
  warranty?: string;
  induction?: string;
  materials?: string;
  care?: string;
  gifts?: string;
}

export type ShopInfoKey = keyof ShopInfo;

export const SHOP_INFO_KEYS: readonly ShopInfoKey[] = [
  'hours',
  'shippingTime',
  'returns',
  'warranty',
  'induction',
  'materials',
  'care',
  'gifts',
];

export const SHOP_INFO_START = '<!-- shop-info:start -->';
export const SHOP_INFO_END = '<!-- shop-info:end -->';

const FIELD_LABEL: Record<ShopInfoKey, string> = {
  hours: 'Giờ trả lời tin',
  shippingTime: 'Thời gian giao hàng',
  returns: 'Chính sách đổi trả',
  warranty: 'Bảo hành',
  induction: 'Dùng được bếp từ',
  materials: 'Chất liệu sản phẩm',
  care: 'Cách dùng & vệ sinh',
  gifts: 'Quà tặng / khuyến mãi',
};

const LABEL_TO_KEY = new Map<string, ShopInfoKey>(SHOP_INFO_KEYS.map((k) => [FIELD_LABEL[k], k]));

function sanitizeValue(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replaceAll(SHOP_INFO_START, '')
    .replaceAll(SHOP_INFO_END, '')
    .trim();
}

/** Renders filled shop-info fields into a delimited Markdown block; blank fields are omitted. */
export function renderShopInfo(info: ShopInfo): string {
  const bullets: string[] = [];
  for (const key of SHOP_INFO_KEYS) {
    const raw = info[key];
    if (!raw) continue;
    const val = sanitizeValue(raw);
    if (!val) continue;
    const [first, ...rest] = val.split('\n');
    const lines = [`- **${FIELD_LABEL[key]}:** ${first}`, ...rest.map((line) => `  ${line}`)];
    bullets.push(lines.join('\n'));
  }

  const body = bullets.length > 0 ? ['## Thông tin shop', '', ...bullets].join('\n') : '## Thông tin shop';
  return `${SHOP_INFO_START}\n${body}\n${SHOP_INFO_END}`;
}

/** Parses the delimited shop-info block from a handbook, or returns null when no valid block exists. */
export function parseShopInfo(handbook: string): ShopInfo | null {
  const startIdx = handbook.indexOf(SHOP_INFO_START);
  if (startIdx < 0) return null;
  const contentStart = startIdx + SHOP_INFO_START.length;
  const endIdx = handbook.indexOf(SHOP_INFO_END, contentStart);
  if (endIdx < 0) return null;

  const block = handbook.slice(contentStart, endIdx);
  const lines = block.replace(/\r\n/g, '\n').split('\n');
  const result: ShopInfo = {};
  let activeKey: ShopInfoKey | null = null;
  let activeLines: string[] = [];

  const flush = () => {
    if (!activeKey) return;
    const joined = activeLines.join('\n').trim();
    if (joined) result[activeKey] = joined;
    activeKey = null;
    activeLines = [];
  };

  for (const line of lines) {
    const match = /^- \*\*(.+?):\*\*\s*(.*)$/.exec(line);
    if (match) {
      flush();
      const key = LABEL_TO_KEY.get(match[1]!.trim());
      if (key) {
        activeKey = key;
        activeLines = [match[2] ?? ''];
      }
      continue;
    }
    if (activeKey && line.startsWith('  ')) {
      activeLines.push(line.slice(2));
    } else if (activeKey && line.trim() === '') {
      activeLines.push('');
    } else if (line.trim() !== '') {
      flush();
    }
  }
  flush();

  return result;
}

/**
 * Replaces an existing shop-info block in-place while preserving surrounding Markdown verbatim,
 * or appends a new block when none exists.
 */
export function upsertShopInfo(handbook: string, info: ShopInfo): string {
  const block = renderShopInfo(info);
  const startIdx = handbook.indexOf(SHOP_INFO_START);
  if (startIdx >= 0) {
    const endIdx = handbook.indexOf(SHOP_INFO_END, startIdx + SHOP_INFO_START.length);
    if (endIdx >= 0) {
      return `${handbook.slice(0, startIdx)}${block}${handbook.slice(endIdx + SHOP_INFO_END.length)}`;
    }
  }
  const trimmed = handbook.trimEnd();
  return trimmed ? `${trimmed}\n\n${block}` : block;
}
