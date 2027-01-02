import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { BadProduct } from '../core/reviews/bad-ratings';
import type { ReviewsStore } from '../core/reviews/reviews-store';
import type { Settings } from '../core/settings';
import type { ChatSyncStore } from '../core/stats/chat-sync-store';
import { PeriodSpecSchema, periodWindow, type PeriodWindow } from '../core/stats/period';
import { Questions } from '../core/stats/questions';
import { ReplyStats } from '../core/stats/replies';
import { saveServiceSettings, serviceSettings, ServiceSettingsSchema } from '../core/stats/service-settings';
import { ServiceWatch, type Watched } from '../core/stats/service-watch';
import type { FigureScope, ServiceSource } from '../core/stats/sources';
import { QUESTION_TOPICS } from '../core/stats/topic-names';
import type { Database } from '../core/store/db';
import type { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS, type RepliesView, type WaitingChat } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface ServiceDeps {
  db: Database;
  ipc: IpcMainLike;
  bus: EventBus;
  audit: AuditLog;
  settings: Settings;
  repo: ShopsRepo;
  inbox: InboxStore;
  reviews: ReviewsStore;
  chats: ChatSyncStore;
  now?: () => number;
}

/** What Tổng quan (`OverviewSources`) and the owner's alerts need from here. */
export interface ServiceWiring {
  source: ServiceSource;
  waitingTooLong: () => number;
  badlyRatedProducts: () => number;
  /** For the alert list, once a minute. */
  checkWaiting: () => Watched[];
  badlyRated: () => BadProduct[];
}

const Query = z.object({ period: PeriodSpecSchema, shopIds: z.array(z.string().min(1).max(200)).max(200) });
const Instant = z.iso.datetime();
const During = z.object({ from: Instant.optional(), to: Instant.optional() });
const ASKED_CHATS = 100;

/** Chăm sóc khách: reply speed, what buyers ask and complain about, who waits too long and which products are badly rated. */
export function wireService(d: ServiceDeps): ServiceWiring {
  const now = d.now ?? Date.now;
  const replies = new ReplyStats(d.db, d.chats);
  const questions = new Questions(d.db, d.chats);
  const watch = new ServiceWatch({ replies, chats: d.chats, reviews: d.reviews, settings: d.settings, repo: d.repo, now });

  const asked = (raw: unknown): { scope: FigureScope; window: PeriodWindow } => {
    const { period, shopIds } = Query.parse(raw);
    const window = periodWindow(period, now());
    return { window, scope: { from: window.from, to: window.to, shopIds, everything: false } };
  };
  d.ipc.handle(CHANNELS.serviceReplies, (_e, raw): RepliesView => {
    const { scope, window } = asked(raw);
    return { bucket: window.bucket, ...replies.report(scope, window.edges) };
  });
  d.ipc.handle(CHANNELS.serviceQuestions, (_e, raw) => questions.counts(asked(raw).scope));
  d.ipc.handle(CHANNELS.serviceAskedChats, (_e, raw, topic) => questions.about(z.enum(QUESTION_TOPICS).parse(topic), asked(raw).scope, ASKED_CHATS));
  d.ipc.handle(CHANNELS.serviceWaiting, (): WaitingChat[] =>
    watch.waitingTooLong().map((w) => ({ conversationId: w.conversationId, shopId: w.shopId, buyerName: d.inbox.get(w.conversationId)?.buyerName ?? '', since: new Date(w.from).toISOString() })),
  );
  d.ipc.handle(CHANNELS.serviceComplaints, (_e, raw) => d.reviews.complaints(During.parse(raw)));
  d.ipc.handle(CHANNELS.serviceBadlyRated, () => watch.badlyRatedProducts());
  d.ipc.handle(CHANNELS.serviceSettings, () => serviceSettings(d.settings));
  d.ipc.handle(CHANNELS.serviceSetSettings, (_e, raw) => {
    saveServiceSettings(d.settings, ServiceSettingsSchema.parse(raw));
    d.audit.record({ actor: 'operator', action: 'settings.service' });
    d.bus.emit({ type: 'service.settings_changed' });
  });

  return {
    source: { replies: (scope) => replies.replies(scope), ratings: (scope) => d.reviews.ratings(scope) },
    waitingTooLong: () => watch.waitingTooLong().length,
    badlyRatedProducts: () => watch.badlyRatedProducts().length,
    checkWaiting: () => watch.check(),
    badlyRated: () => watch.badlyRatedProducts(),
  };
}
