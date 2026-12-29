import { parse } from 'yaml';
import { z } from 'zod';
import { ONLINE_PLATFORMS, type OnlinePlatform } from '../domain';
import bannedRaw from '../../../config/policy/banned-words.yaml?raw';
import platformsRaw from '../../../config/policy/platforms.yaml?raw';
import sensitiveRaw from '../../../config/policy/sensitive.vi.yaml?raw';

const PlatformPolicySchema = z.object({
  maxLength: z.number().int().positive(),
  maxConsecutiveSellerMessages: z.number().int().positive(),
  replyWindowDays: z.number().positive(),
  minGapMs: z.number().int().min(0),
  maxGapMs: z.number().int().min(0),
});
export type PlatformPolicy = z.infer<typeof PlatformPolicySchema>;

const PlatformsSchema = z.object(Object.fromEntries(ONLINE_PLATFORMS.map((p) => [p, PlatformPolicySchema])) as Record<OnlinePlatform, typeof PlatformPolicySchema>);
const BannedSchema = z.object({
  common: z.array(z.string().min(1)),
  byPlatform: z.partialRecord(z.enum(ONLINE_PLATFORMS), z.array(z.string().min(1))).default({}),
});

const SensitiveSchema = z.record(z.string().min(1), z.array(z.string().min(1)).min(1));

export interface Policy {
  platforms: Record<OnlinePlatform, PlatformPolicy>;
  bannedWords: { common: string[]; byPlatform: Partial<Record<OnlinePlatform, string[]>> };
  /** Sensitivity-gate lexicon, keyed by category (returns, complaints, …). */
  sensitive: Record<string, string[]>;
}

let cached: Policy | null = null;

export function loadPolicy(): Policy {
  cached ??= {
    platforms: PlatformsSchema.parse(parse(platformsRaw)),
    bannedWords: BannedSchema.parse(parse(bannedRaw)),
    sensitive: SensitiveSchema.parse(parse(sensitiveRaw)),
  };
  return cached;
}
