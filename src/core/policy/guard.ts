import type { OnlinePlatform } from '../domain';
import { loadPolicy } from './config';
import { normalizeVi } from './normalize';
import { containsWord } from './word-match';

export type GuardReason = 'phone' | 'url' | 'email' | 'banned_word' | 'too_long' | 'consecutive_limit' | 'reply_window';

export type GuardResult = { ok: true } | { ok: false; reasons: GuardReason[]; matches: string[] };

export interface GuardInput {
  platform: OnlinePlatform;
  text: string;
  sellerMessagesSinceBuyer: number;
  lastBuyerMessageAt: string | null;
  now: Date;
}

// Vietnamese mobile numbers, also when split by spaces/dots/dashes/parentheses.
const PHONE = /(?<!\d)(?:\+?84|0)[35789]\d{8}(?!\d)/;
// The same number as people group it (0912 345 678), read without joining it to other digits around it
// ("1. 0912 345 678", two numbers in a row). Groups have two digits or more, so a list like "0.5 1.5 2.5" is no number.
const GROUPED_PHONE = /(?<!\d)(?:\+?84[\s.\-()]{0,2}|0)[35789]\d(?:\d|[\s.\-()]{1,2}\d(?=\d)){7}(?!\d)/;
const URL_LIKE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|vn|net|org|me|io|ly|link|shop|store|xyz|info|biz|co)(?![a-z0-9])/i;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** The first Vietnamese mobile number and the first email address in a text, if any. */
export function findContact(text: string): { phone: string | null; email: string | null } {
  const digitsJoined = text.replace(/(?<=[\d+])[\s.\-()]+(?=\d)/g, '');
  const phone = PHONE.exec(digitsJoined)?.[0] ?? GROUPED_PHONE.exec(text)?.[0].replace(/[^\d+]/g, '') ?? null;
  return { phone, email: EMAIL.exec(text)?.[0] ?? null };
}

/**
 * Deterministic content guard (spec §6.4 step 2). It only blocks; it never rewrites text.
 */
export function checkContent(input: GuardInput): GuardResult {
  const policy = loadPolicy();
  const limits = policy.platforms[input.platform];
  const reasons: GuardReason[] = [];
  const matches: string[] = [];

  const { phone, email } = findContact(input.text);
  if (phone) {
    reasons.push('phone');
    matches.push(phone);
  }

  const url = URL_LIKE.exec(input.text);
  if (url) {
    reasons.push('url');
    matches.push(url[0]);
  }

  if (email) {
    reasons.push('email');
    matches.push(email);
  }

  const normalized = normalizeVi(input.text);
  const words = [...policy.bannedWords.common, ...(policy.bannedWords.byPlatform[input.platform] ?? [])];
  const banned = words.filter((w) => containsWord(normalized, w));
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
