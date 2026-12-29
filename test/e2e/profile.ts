import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SHOPMANAGER_CONFIG_FILE } from '../../src/main/shopmanager/local-config';

/**
 * A data folder for a test app, new unless `dir` is given, with the ShopManager engine off. The engine
 * is on by default: without this file the app takes the ShopManager token from ~/.claude.json and
 * reads the owner's real shops and chats into the test.
 */
export function prepareProfile(dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'))): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, SHOPMANAGER_CONFIG_FILE), JSON.stringify({ enabled: false }));
  return dir;
}

/** What the ShopManager engine left in a profile, removed shops included. Must be empty after every test. */
export function shopManagerTraces(userData: string): string[] {
  const db = new Database(path.join(userData, 'shopdesk.sqlite'), { readonly: true, fileMustExist: true });
  try {
    const rows = db
      .prepare(
        `SELECT 'audit: ' || action AS trace FROM audit_log WHERE action LIKE 'shopmanager.%'
         UNION SELECT 'shop: ' || display_name FROM shops WHERE shopmanager_id IS NOT NULL
         ORDER BY trace`,
      )
      .all() as { trace: string }[];
    return rows.map((r) => r.trace);
  } finally {
    db.close();
  }
}
