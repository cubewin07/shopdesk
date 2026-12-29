import { randomBytes } from 'node:crypto';
import type { AuditLog } from '../../core/audit';
import type { OnlineShop } from '../../core/domain';
import { secretKeys, type SecretStore } from '../../core/secrets';
import type { ShopsRepo } from '../../core/store/shops-repo';
import type { Detection } from '../../connectors/sapo/detection';
import { SapoHub } from '../../connectors/sapo/hub';
import { SapoConnector } from '../../connectors/sapo/sapo-connector';
import type { PlatformConnector } from '../../connectors/types';
import { startSapoBridge, type SapoBridge } from './bridge';
import { loadSapoConfig, type SapoConfig } from './local-config';

export interface SapoWiring {
  config: SapoConfig;
  /** The Sapo connector for a Sapo shop, or null for any other shop. */
  connectorFor(shop: OnlineShop): PlatformConnector | null;
  /** The token the Chrome extension needs (created once, kept in the SecretStore). */
  token(): string;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Sapo inbox via the Chrome extension: hub + localhost bridge + one connector per Sapo page.
 * New pages become draft_only shops through `adopt`. Dry run is on unless sapo.local.json says otherwise.
 */
export function wireSapo(d: {
  userDataDir: string;
  secrets: SecretStore;
  repo: ShopsRepo;
  audit: AuditLog;
  adopt: (shop: OnlineShop) => Promise<void>;
  log: (msg: string, details?: unknown) => void;
  /** Detection only (ShopManager engine on): buyer messages go here; no Sapo shops, no sends through Sapo. */
  detectOnly?: (d: Detection) => void;
}): SapoWiring {
  const { config, error } = loadSapoConfig(d.userDataDir);
  if (error) d.log(error);
  const token = () => {
    let t = d.secrets.get(secretKeys.sapoBridgeToken);
    if (!t) {
      t = randomBytes(32).toString('base64url');
      d.secrets.set(secretKeys.sapoBridgeToken, t);
    }
    return t;
  };
  const hub = new SapoHub({
    dryRun: config.dryRun,
    allowPages: config.allowPages,
    detectOnly: d.detectOnly,
    onPage: (page) => {
      const { shop, created } = d.repo.upsertSapoShop(page);
      if (created) void d.adopt(shop).catch((e: unknown) => d.log('sapo shop adopt failed', { error: String(e) }));
    },
    onError: (msg) => {
      d.log('sapo frame rejected', { error: msg });
      d.audit.record({ actor: 'system', action: 'sapo.frame_rejected', details: { error: msg } });
    },
    onDryRun: (cmd) => {
      const shop = d.repo.bySapoPage(cmd.pageId);
      d.audit.record({ actor: 'system', action: 'sapo.dry_run_send', shopId: shop?.id, details: { platform: shop?.platform ?? null, conversation: cmd.conversationId, chars: cmd.text.length } });
    },
  });
  let bridge: SapoBridge | null = null;
  return {
    config,
    connectorFor: (shop) => (shop.source === 'sapo' && shop.sapoPageId ? new SapoConnector(hub, { platform: shop.platform, sapoPageId: shop.sapoPageId }) : null),
    token,
    async start() {
      if (!config.enabled) return;
      bridge = await startSapoBridge({ port: config.port, token: token(), hub, log: (m) => d.log(m) });
      d.log('sapo bridge listening', { port: bridge.port, dryRun: config.dryRun });
    },
    async stop() {
      await bridge?.close();
      bridge = null;
    },
  };
}
