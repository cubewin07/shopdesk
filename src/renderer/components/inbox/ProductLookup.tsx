import { useEffect, useState } from 'react';
import type { ProductVariant } from '../../../connectors/types';
import type { StoredProduct } from '../../../core/orders/products-store';
import { vi } from '../../i18n/vi';
import { formatMoney } from '../orders/format';

const DEBOUNCE_MS = 200;

/** Format a single product-variant fact line built exclusively from synced product fields (G5). */
export function formatProductLine(product: Pick<StoredProduct, 'name'>, variant: ProductVariant): string {
  const price = new Intl.NumberFormat('vi-VN').format(variant.price);
  const stock = variant.stock > 0 ? vi.inbox.buyerPanel.available : vi.inbox.buyerPanel.outOfStock;
  return `${product.name} ${variant.name}: ${price}đ, ${stock}`;
}

/** Price and stock per variant, from the synced products of this shop (G5). */
export function ProductLookup({ shopId, onInsert }: { shopId: string; onInsert?: (line: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<StoredProduct[] | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      void window.shopdesk.products.search({ shopId, query: q }).then((r) => {
        if (live) setResults(r);
      });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, shopId]);

  const t = vi.inbox.buyerPanel;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="label-sm">{t.products}</h3>
      <input
        data-testid="product-search"
        value={query}
        maxLength={100}
        placeholder={t.searchPlaceholder}
        onChange={(e) => setQuery(e.target.value)}
        className="field w-full text-sm"
      />
      {results?.length === 0 && <p className="text-[13.5px] text-muted">{t.noProducts}</p>}
      <ul className="flex flex-col gap-2">
        {results?.map((p) => (
          <li key={p.platformProductId} className="rounded-[18px] border-2 border-line bg-white p-2.5 text-[13px]">
            <div className="min-w-0 font-semibold break-words">{p.name}</div>
            <div className="mt-1 flex flex-col gap-1.5">
              {p.variants.map((v) => (
                <div key={v.name} className="flex items-center justify-between gap-2">
                  <span className={`min-w-0 break-words ${v.stock > 0 ? 'text-ink' : 'text-muted line-through'}`}>
                    {v.name} · {formatMoney(v.price, 'VND')} · {v.stock > 0 ? t.inStock(v.stock) : t.outOfStock}
                  </span>
                  {onInsert && (
                    <button
                      type="button"
                      data-testid={`insert-${p.platformProductId}-${v.name}`}
                      onClick={() => onInsert(formatProductLine(p, v))}
                      className="shrink-0 rounded-md border border-control bg-sheet px-2 py-0.5 text-[11.5px] font-semibold text-ink transition-colors duration-[var(--dur-fast)] hover:border-jade hover:bg-jade-tint hover:text-jade-deep active:scale-[0.98]"
                    >
                      {t.insertIntoReply}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
