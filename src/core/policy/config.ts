import { parse } from 'yaml';
import { z } from 'zod';
import { PLATFORMS, type Platform } from '../domain';
import bannedRaw from '../../../config/policy/banned-words.yaml?raw';
import platformsRaw from '../../../config/policy/platforms.yaml?raw';

const PlatformPolicySchema = z.object({
  maxLength: z.number().int().positive(),
  maxConsecutiveSellerMessages: z.number().int().positive(),
  replyWindowDays: z.number().positive(),
  minGapMs: z.number().int().min(0),
  maxGapMs: z.number().int().min(0),
});
export type PlatformPolicy = z.infer<typeof PlatformPolicySchema>;

const PlatformsSchema = z.object(Object.fromEntries(PLATFORMS.map((p) => [p, PlatformPolicySchema])) as Record<Platform, typeof PlatformPolicySchema>);
const BannedSchema = z.object({
  common: z.array(z.string().min(1)),
  byPlatform: z.partialRecord(z.enum(PLATFORMS), z.array(z.string().min(1))).default({}),
});

export interface Policy {
  platforms: Record<Platform, PlatformPolicy>;
  bannedWords: { common: string[]; byPlatform: Partial<Record<Platform, string[]>> };
}

let cached: Policy | null = null;

export function loadPolicy(): Policy {
  cached ??= {
    platforms: PlatformsSchema.parse(parse(platformsRaw)),
    bannedWords: BannedSchema.parse(parse(bannedRaw)),
  };
  return cached;
}
