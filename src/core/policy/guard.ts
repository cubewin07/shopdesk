import type { Platform } from '../domain';
import { loadPolicy } from './config';
import { normalizeVi } from './normalize';

export type GuardReason = 'phone' | 'url' | 'email' | 'banned_word' | 'too_long' | 'consecutive_limit' | 'reply_window';

export type GuardResult = { ok: true } | { ok: false; reasons: GuardReason[]; matches: string[] };

export interface GuardInput {
  platform: Platform;
  text: string;
  sellerMessagesSinceBuyer: number;
  lastBuyerMessageAt: string | null;
  now: Date;
}

// Vietnamese mobile numbers, also when split by spaces/dots/dashes/parentheses.
const PHONE = /(?<!\d)(?:\+?84|0)[35789]\d{8}(?!\d)/;
const URL_LIKE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|vn|net|org|me|io|ly|link|shop|store|xyz|info|biz|co)(?![a-z0-9])/i;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Deterministic content guard (spec §6.4 step 2). It only blocks; it never rewrites text.
 */
export function checkContent(input: GuardInput): GuardResult {
  const policy = loadPolicy();
  const limits = policy.platforms[input.platform];
  const reasons: GuardReason[] = [];
  const matches: string[] = [];

  const digitsJoined = input.text.replace(/(?<=[\d+])[\s.\-()]+(?=\d)/g, '');
  const phone = PHONE.exec(digitsJoined);
  if (phone) {
    reasons.push('phone');
    matches.push(phone[0]);
  }

  const url = URL_LIKE.exec(input.text);
  if (url) {
    reasons.push('url');
    matches.push(url[0]);
  }

  const email = EMAIL.exec(input.text);
  if (email) {
    reasons.push('email');
    matches.push(email[0]);
  }

  const normalized = normalizeVi(input.text);
  const words = [...policy.bannedWords.common, ...(policy.bannedWords.byPlatform[input.platform] ?? [])];
  const banned = words.filter((w) => new RegExp(`(?<![a-z0-9])${escapeRe(normalizeVi(w))}(?![a-z0-9])`).test(normalized));
  if (banned.length) {
    reasons.push('banned_word');
    matches.push(...banned);
  }

  if ([...input.text].length > limits.maxLength) reasons.push('too_long');
  if (input.sellerMessagesSinceBuyer >= limits.maxConsecutiveSellerMessages) reasons.push('consecutive_limit');

  const windowMs = limits.replyWindowDays * 86_400_000;
  if (!input.lastBuyerMessageAt || input.now.getTime() - new Date(input.lastBuyerMessageAt).getTime() > windowMs) {
    reasons.push('reply_window');
  }

  return reasons.length ? { ok: false, reasons, matches } : { ok: true };
}
