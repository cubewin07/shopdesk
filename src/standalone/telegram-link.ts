import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { z } from 'zod';

const LineSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), bot: z.string(), owners: z.array(z.string()) }),
  z.object({ type: z.literal('update'), update: z.unknown() }),
  z.object({ type: z.literal('result'), reqId: z.number(), ok: z.boolean(), result: z.unknown().optional(), error: z.string().optional() }),
  z.object({ type: z.literal('error'), error: z.string() }),
]);

/**
 * The runner's side of scripts/shopdesk-telegram-bot.cjs (ShopDesk's Electron holds the bot key).
 * Restarts the helper if it stops; requests made while it is down fail fast.
 */
export class TelegramLink {
  owners: string[] = [];
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, (r: { ok: boolean; result?: unknown; error?: string }) => void>();
  private stopped = false;

  constructor(
    private readonly o: { command: string; args: string[]; onUpdate(u: unknown): void; log(msg: string): void },
  ) {}

  start(): Promise<void> {
    return new Promise((resolve) => {
      const child = spawn(this.o.command, this.o.args, { stdio: ['pipe', 'pipe', 'pipe'] });
      this.child = child;
      let ready = false;
      createInterface({ input: child.stdout }).on('line', (line) => {
        let parsed: z.infer<typeof LineSchema>;
        try {
          const r = LineSchema.safeParse(JSON.parse(line));
          if (!r.success) return;
          parsed = r.data;
        } catch {
          return; // Electron's own console noise
        }
        if (parsed.type === 'ready') {
          this.owners = parsed.owners;
          ready = true;
          this.o.log(`telegram: bot @${parsed.bot} sẵn sàng, nhận lệnh từ ${parsed.owners.length} chat`);
          resolve();
        } else if (parsed.type === 'update') this.o.onUpdate(parsed.update);
        else if (parsed.type === 'result') {
          this.pending.get(parsed.reqId)?.(parsed);
          this.pending.delete(parsed.reqId);
        } else this.o.log(`telegram: ${parsed.error}`);
      });
      child.stderr.on('data', () => {});
      child.on('close', () => {
        this.child = null;
        for (const done of this.pending.values()) done({ ok: false, error: 'telegram helper stopped' });
        this.pending.clear();
        if (!ready) resolve();
        if (!this.stopped) setTimeout(() => void this.start(), 10_000);
      });
    });
  }

  request(method: string, params: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown; error?: string }> {
    if (!this.child) return Promise.resolve({ ok: false, error: 'telegram helper not running' });
    const reqId = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(reqId, resolve);
      this.child!.stdin.write(`${JSON.stringify({ reqId, method, params })}\n`);
    });
  }

  stop(): void {
    this.stopped = true;
    this.child?.stdin.end();
  }
}
