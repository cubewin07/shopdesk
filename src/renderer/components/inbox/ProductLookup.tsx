import { useEffect, useState } from 'react';
import type { StoredProduct } from '../../../core/orders/products-store';
import { vi } from '../../i18n/vi';
import { formatMoney } from '../orders/format';

const DEBOUNCE_MS = 200;

/** Price and stock per variant, from the synced products of this shop (G5). */
export function ProductLookup({ shopId }: { shopId: string }) {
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
      <ul className="flex flex-col gap-2.5">
        {results?.map((p) => (
          <li key={p.platformProductId} className="text-[13px]">
            <div className="font-semibold">{p.name}</div>
            {p.variants.map((v) => (
              <div key={v.name} className={v.stock > 0 ? 'text-ink' : 'text-muted line-through'}>
                {v.name} · {formatMoney(v.price, 'VND')} · {v.stock > 0 ? t.inStock(v.stock) : t.outOfStock}
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
