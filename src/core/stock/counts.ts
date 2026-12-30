import type { Database } from '../store/db';
import type { Stock } from './stock';

export interface CountLine {
  goodsId: string;
  counted: number;
  /** On hand when it was counted. */
  expected: number;
}
export interface StockCount {
  id: string;
  note: string;
  createdAt: string;
  doneAt: string | null;
  lines: CountLine[];
}

/** Kiểm kho: goods counted over an hour or a day, kept as they are typed, and written to stock at the end. */
export class Counts {
  constructor(
    private readonly db: Database,
    private readonly stock: Stock,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The count that is under way, or a new one. */
  start(): string {
    const open = this.db.prepare('SELECT id FROM stock_counts WHERE done_at IS NULL').pluck().get() as string | undefined;
    if (open) return open;
    const id = `KK${String((this.db.prepare('SELECT COUNT(*) FROM stock_counts').pluck().get() as number) + 1).padStart(4, '0')}`;
    this.db.prepare('INSERT INTO stock_counts (id, created_at) VALUES (?, ?)').run(id, this.now().toISOString());
    return id;
  }

  /** `counted` null takes the line out. What lay there is noted now, so a sale before the end isn't a missing piece. */
  put(id: string, goodsId: string, counted: number | null): void {
    this.open(id);
    if (counted === null) {
      this.db.prepare('DELETE FROM stock_count_lines WHERE count_id = ? AND goods_id = ?').run(id, goodsId);
      return;
    }
    const level = this.stock.levels().find((l) => l.goodsId === goodsId);
    if (!level || this.db.prepare('SELECT 1 FROM goods_parts WHERE goods_id = ?').get(goodsId)) throw new Error('not goods that can be counted');
    this.db
      .prepare(
        `INSERT INTO stock_count_lines (count_id, goods_id, position, counted, expected) SELECT ?, ?, COALESCE(MAX(position), 0) + 1, ?, ? FROM stock_count_lines WHERE count_id = ?
         ON CONFLICT (count_id, goods_id) DO UPDATE SET counted = excluded.counted, expected = excluded.expected`,
      )
      .run(id, goodsId, counted, level.onHand, id);
  }

  /** Writes the differences. Goods that weren't counted stay as they are. */
  finish(id: string, note = ''): number {
    return this.db.transaction(() => {
      const count = this.open(id);
      if (count.lines.length === 0) throw new Error('nothing counted');
      this.db.prepare('UPDATE stock_counts SET done_at = ?, note = ? WHERE id = ?').run(this.now().toISOString(), note, id);
      const off = count.lines.filter((l) => l.counted !== l.expected);
      for (const l of off) this.stock.change(l.goodsId, l.counted - l.expected, 'count', { ref: id, note });
      return off.length;
    })();
  }

  /** Drops a count that was never finished. */
  drop(id: string): void {
    this.open(id);
    this.db.prepare('DELETE FROM stock_counts WHERE id = ?').run(id);
  }

  /** Newest first. */
  all(limit = 100): StockCount[] {
    const lines = this.db.prepare('SELECT goods_id AS goodsId, counted, expected FROM stock_count_lines WHERE count_id = ? ORDER BY position DESC');
    return (this.db.prepare('SELECT id, note, created_at AS createdAt, done_at AS doneAt FROM stock_counts ORDER BY created_at DESC, id DESC LIMIT ?').all(limit) as Omit<StockCount, 'lines'>[]).map((c) => ({
      ...c,
      lines: lines.all(c.id) as CountLine[],
    }));
  }

  private open(id: string): StockCount {
    const count = this.all().find((c) => c.id === id);
    if (!count || count.doneAt) throw new Error('not under way');
    return count;
  }
}
