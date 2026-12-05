import { randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 8;
const TTL_MS = 10 * 60_000;
const MAX_WRONG = 5;

/** One-time pairing codes (spec §6.7): one live code, 10 minutes, burned after 5 wrong tries. */
export class PairingCodes {
  private live: { code: string; expiresAt: number; wrong: number } | null = null;
  private readonly now: () => Date;

  constructor(now?: () => Date) {
    this.now = now ?? (() => new Date());
  }

  issue(): { code: string; expiresAt: string } {
    let code = '';
    for (let i = 0; i < LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
    const expiresAt = this.now().getTime() + TTL_MS;
    this.live = { code, expiresAt, wrong: 0 };
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  consume(input: string): 'ok' | 'invalid' {
    const live = this.live;
    if (!live || this.now().getTime() > live.expiresAt) {
      this.live = null;
      return 'invalid';
    }
    if (input.trim().toUpperCase() === live.code) {
      this.live = null;
      return 'ok';
    }
    if (++live.wrong >= MAX_WRONG) this.live = null;
    return 'invalid';
  }
}
