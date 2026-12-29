import { randomUUID } from 'node:crypto';
import type { OnlinePlatform } from '../../core/domain';
import type { SendResult } from '../types';
import { toDetections, type Detection } from './detection';
import { parseSapoFrame, SapoPayloadError, type SapoEvent } from './parse';

export interface SendCommand {
  id: string;
  pageId: string;
  conversationId: string;
  text: string;
}

export interface SapoPage {
  pageId: string;
  platform: OnlinePlatform;
  name: string;
}

export interface SapoPageSink {
  onEvent(e: Extract<SapoEvent, { type: 'inbox' }> | Extract<SapoEvent, { type: 'sent' }>): void;
}

export interface SapoHubOptions {
  /** Approved sends are reported, never handed to the extension. */
  dryRun: boolean;
  /** When set, only these Sapo page ids reach ShopDesk. */
  allowPages?: string[];
  /** First frame from an unknown page: create its shop and `register` a sink. */
  onPage: (page: SapoPage) => void;
  onError: (message: string) => void;
  onDryRun?: (cmd: Omit<SendCommand, 'id'>) => void;
  sendTimeoutMs?: number;
  /**
   * Detection only: buyer messages become detections for this callback; no Sapo shop is created and
   * nothing is sent through Sapo (ShopManager reads and answers Shopee/TikTok).
   */
  detectOnly?: (d: Detection) => void;
}

const MAX_EARLY_EVENTS = 200;

interface Pending {
  cmd: SendCommand;
  resolve: (r: SendResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The ShopDesk side of the Chrome extension link, without any transport: frames in, send commands
 * out. Sends finish on the extension's result or on Sapo's `post_inbox_msg` echo, whichever is first.
 */
export class SapoHub {
  private readonly sinks = new Map<string, SapoPageSink>();
  private readonly known = new Set<string>();
  /** Events for a page whose connector hasn't registered yet (its shop is being created). */
  private readonly early = new Map<string, Parameters<SapoPageSink['onEvent']>[0][]>();
  private queue: SendCommand[] = [];
  private readonly pending = new Map<string, Pending>();
  private readonly waiters = new Set<() => void>();

  constructor(private readonly o: SapoHubOptions) {}

  get dryRun(): boolean {
    return this.o.dryRun;
  }

  pages(): string[] {
    return [...this.known];
  }

  register(pageId: string, sink: SapoPageSink): () => void {
    this.sinks.set(pageId, sink);
    const held = this.early.get(pageId) ?? [];
    this.early.delete(pageId);
    for (const e of held) sink.onEvent(e);
    return () => {
      if (this.sinks.get(pageId) === sink) this.sinks.delete(pageId);
    };
  }

  ingestFrames(frames: string[]): void {
    for (const raw of frames) {
      let events: SapoEvent[];
      try {
        events = parseSapoFrame(raw);
      } catch (e) {
        this.o.onError(e instanceof SapoPayloadError ? e.message : `sapo frame: ${String(e)}`);
        continue;
      }
      for (const e of events) this.route(e);
    }
  }

  requestSend(input: Omit<SendCommand, 'id'>): Promise<SendResult> {
    if (this.o.detectOnly) return Promise.resolve({ ok: false, error: 'sapo_detect_only' });
    if (this.o.dryRun) {
      this.o.onDryRun?.(input);
      return Promise.resolve({ ok: false, error: 'dry_run' });
    }
    const cmd: SendCommand = { id: randomUUID(), ...input };
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.finish(cmd.id, { ok: false, error: 'timeout' }), this.o.sendTimeoutMs ?? 60_000);
      this.pending.set(cmd.id, { cmd, resolve, timer });
      this.queue.push(cmd);
      for (const w of this.waiters) w();
    });
  }

  /** Commands the extension should run now (each handed out once). */
  takeCommands(): SendCommand[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /** Long-poll: resolves as soon as there is a command, or with [] after `ms`. */
  waitForCommands(ms: number): Promise<SendCommand[]> {
    if (this.queue.length) return Promise.resolve(this.takeCommands());
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve(this.takeCommands());
      };
      const timer = setTimeout(done, ms);
      this.waiters.add(done);
    });
  }

  result(r: { id: string; ok: boolean; platformMessageId?: string; error?: string }): void {
    this.finish(r.id, r.ok ? { ok: true, platformMessageId: r.platformMessageId ?? `sapo:${r.id}` } : { ok: false, error: r.error ?? 'failed' });
  }

  private finish(id: string, r: SendResult): void {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    this.queue = this.queue.filter((c) => c.id !== id);
    p.resolve(r);
  }

  private route(e: SapoEvent): void {
    if (e.type === 'sent') {
      const match = [...this.pending.values()].find((p) => p.cmd.conversationId === e.conversationId && (e.text === null || p.cmd.text.trim() === e.text.trim()));
      if (match) this.finish(match.cmd.id, e.ok ? { ok: true, platformMessageId: e.platformMessageId ?? `sapo:${match.cmd.id}` } : { ok: false, error: e.error ?? 'failed' });
      if (e.pageId) this.sinks.get(e.pageId)?.onEvent(e);
      return;
    }
    if (this.o.detectOnly) {
      for (const d of toDetections(e)) this.o.detectOnly(d);
      return;
    }
    if (!e.platform) return;
    if (this.o.allowPages && !this.o.allowPages.includes(e.pageId)) return;
    if (!this.known.has(e.pageId)) {
      this.known.add(e.pageId);
      if (!this.sinks.has(e.pageId)) this.o.onPage({ pageId: e.pageId, platform: e.platform, name: e.pageName });
    }
    const sink = this.sinks.get(e.pageId);
    if (sink) sink.onEvent(e);
    else this.early.set(e.pageId, [...(this.early.get(e.pageId) ?? []), e].slice(-MAX_EARLY_EVENTS));
  }
}
