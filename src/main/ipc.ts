import { z } from 'zod';
import type { NavCommand } from '../core/browser';
import { NewShopInputSchema } from '../core/domain';
import { normalizeAddress } from './browser/address';
import type { DownloadRegistry } from './browser/downloads';
import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { EnqueueResult } from '../core/outbox/outbox';
import { FakeConnector } from '../connectors/fake/fake-connector';
import type { ConnectorHost } from './connectors/connector-host';
import { DuplicateShopNameError } from '../core/store/shops-repo';
import { CHANNELS, type AddShopResult, type ContentBounds } from '../shared/ipc';
import type { ShopManager } from './shops/shop-manager';

export interface IpcMainLike {
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void;
  on(channel: string, fn: (event: unknown, ...args: unknown[]) => void): void;
}

export interface RendererBridge {
  send(channel: string, payload: unknown): void;
  setContentBounds(bounds: ContentBounds): void;
}

const ERR_DUPLICATE = 'Tên shop đã tồn tại trên sàn này';
const ERR_INVALID = 'Thông tin shop không hợp lệ';

const Id = z.string().min(1);
const Bounds = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().min(0), height: z.number().int().min(0) });
const Mode = z.enum(['auto', 'draft_only', 'off']);
const Filter = z.object({ view: z.enum(['all', 'unread', 'needs_reply']), shopId: Id.optional(), limit: z.number().int().min(1).max(500).optional() });
// `origin` is deliberately not accepted: everything from the renderer is a human reply.
const SendReq = z.object({ conversationId: Id, text: z.string().max(5000), basedOnMessageId: Id.nullable() });

const NavCmd = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['back', 'forward', 'reload', 'stop', 'home']) }),
  z.object({ kind: z.literal('go'), url: z.string().max(4000) }),
]);

function parseNav(raw: unknown): NavCommand {
  const cmd = NavCmd.parse(raw);
  if (cmd.kind !== 'go') return cmd;
  const url = normalizeAddress(cmd.url);
  if (!url) throw new Error('invalid address');
  return { kind: 'go', url };
}

export interface InboxIpcDeps {
  inbox: InboxStore;
  host: ConnectorHost;
  downloads: DownloadRegistry;
  showItemInFolder: (filePath: string) => void;
}

export function registerIpc(ipc: IpcMainLike, manager: ShopManager, bus: EventBus, renderer: RendererBridge, { inbox, host, downloads, showItemInFolder }: InboxIpcDeps): () => void {
  ipc.handle(CHANNELS.shopsList, () => manager.list());

  ipc.handle(CHANNELS.shopsAdd, async (_e, raw): Promise<AddShopResult> => {
    const parsed = NewShopInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: ERR_INVALID };
    try {
      return { ok: true, shop: await manager.add(parsed.data) };
    } catch (e) {
      if (e instanceof DuplicateShopNameError) return { ok: false, error: ERR_DUPLICATE };
      throw e;
    }
  });

  ipc.handle(CHANNELS.shopsRemove, (_e, id, deleteData) => manager.remove(Id.parse(id), { deleteData: z.boolean().parse(deleteData) }));
  ipc.handle(CHANNELS.shopsShow, (_e, id) => manager.show(id === null ? null : Id.parse(id)));
  ipc.handle(CHANNELS.shopsSetMode, (_e, id, mode) => manager.setMode(Id.parse(id), Mode.parse(mode)));

  ipc.handle(CHANNELS.inboxList, (_e, raw) => inbox.list(Filter.parse(raw)));
  ipc.handle(CHANNELS.inboxMessages, (_e, id) => inbox.messages(Id.parse(id)));
  ipc.handle(CHANNELS.inboxMarkRead, (_e, id) => inbox.markRead(Id.parse(id)));
  ipc.handle(CHANNELS.inboxSend, (_e, raw): EnqueueResult => {
    const req = SendReq.safeParse(raw);
    if (!req.success) return { status: 'invalid', error: 'bad_request' };
    return host.send({ ...req.data, origin: 'human_app' });
  });
  ipc.handle(CHANNELS.devSimulateBuyer, async (_e, shopId, text, conversationId) => {
    const connector = host.connectorOf(Id.parse(shopId));
    if (!(connector instanceof FakeConnector)) throw new Error('simulateBuyer only works for fake shops');
    await connector.simulateBuyerMessage(z.string().min(1).max(2000).parse(text), conversationId === undefined ? undefined : Id.parse(conversationId));
  });

  ipc.handle(CHANNELS.browserNavigate, (_e, id, raw) => manager.navigate(Id.parse(id), parseNav(raw)));
  ipc.handle(CHANNELS.browserState, (_e, id) => manager.navState(Id.parse(id)));
  ipc.handle(CHANNELS.browserShowInFolder, (_e, id) => {
    const filePath = downloads.pathOf(Id.parse(id));
    if (!filePath) throw new Error('unknown download');
    showItemInFolder(filePath);
  });

  ipc.on(CHANNELS.layoutBounds, (_e, raw) => {
    const b = Bounds.safeParse(raw);
    if (b.success) renderer.setContentBounds(b.data);
  });

  return bus.onAny((e) => renderer.send(CHANNELS.events, e));
}
