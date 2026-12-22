import { vi } from '../../i18n/vi';
import { SHOP_INFO_KEYS, type ShopInfo, type ShopInfoKey } from './shop-info';

const t = vi.handbooks.shopInfo;
const COMPACT_FIELDS = new Set<ShopInfoKey>(['hours', 'shippingTime']);

export interface ShopInfoFormProps {
  value: ShopInfo;
  onChange: (next: ShopInfo) => void;
  disabled?: boolean;
  hasExtraMarkdown?: boolean;
}

/** Guided cookware shop-info form; blank fields are omitted when written to Markdown. */
export function ShopInfoForm({ value, onChange, disabled = false, hasExtraMarkdown = false }: ShopInfoFormProps) {
  const update = (key: ShopInfoKey, nextVal: string) => {
    onChange({ ...value, [key]: nextVal });
  };

  return (
    <div data-testid="shop-info-form" className="min-h-0 flex-1 overflow-y-auto pr-1">
      <div className="mb-4 rounded-[20px] bg-cobalt-tint px-5 py-3.5">
        <h2 className="font-display text-lg font-bold text-cobalt">{t.introTitle}</h2>
        <p className="mt-1 text-[13.5px] leading-relaxed text-quiet">{t.introBody}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-[18px] border-2 border-line bg-white p-5 md:grid-cols-2">
        {SHOP_INFO_KEYS.map((key) => {
          const field = t.fields[key];
          const fieldValue = value[key] ?? '';
          const id = `shop-info-${key}`;
          const isCompact = COMPACT_FIELDS.has(key);

          return (
            <div key={key} className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={id} className="label-sm text-ink-soft">
                {field.label}
              </label>
              {isCompact ? (
                <input
                  id={id}
                  data-testid={id}
                  type="text"
                  disabled={disabled}
                  value={fieldValue}
                  onChange={(e) => update(key, e.target.value)}
                  placeholder={field.placeholder}
                  className="field min-w-0 transition-colors duration-150 focus:border-cobalt focus:outline-none motion-reduce:transition-none"
                />
              ) : (
                <textarea
                  id={id}
                  data-testid={id}
                  rows={2}
                  disabled={disabled}
                  value={fieldValue}
                  onChange={(e) => update(key, e.target.value)}
                  placeholder={field.placeholder}
                  className="min-w-0 resize-y rounded-[18px] border-2 border-line bg-white px-4 py-2.5 text-[0.95rem] leading-relaxed text-ink transition-colors duration-150 placeholder:text-muted focus:border-cobalt focus:outline-none disabled:opacity-50 motion-reduce:transition-none"
                />
              )}
            </div>
          );
        })}
      </div>

      {hasExtraMarkdown && (
        <p className="mt-3 text-[13px] text-muted">{t.preserveNote}</p>
      )}
    </div>
  );
}
