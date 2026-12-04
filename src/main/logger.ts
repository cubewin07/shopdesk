import { mkdirSync } from 'node:fs';
import path from 'node:path';
import pino, { type Logger } from 'pino';

/** Structured log file at <userData>/logs/shopdesk.log (spec §6.9). */
export function createLogger(userDataDir: string): Logger {
  const dir = path.join(userDataDir, 'logs');
  mkdirSync(dir, { recursive: true });
  return pino({ level: 'info' }, pino.destination({ dest: path.join(dir, 'shopdesk.log'), sync: false, mkdir: true }));
}
