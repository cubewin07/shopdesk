import { z } from 'zod';
import type { GuardResult } from '../core/policy/guard';
import type { GateResult } from '../core/policy/sensitivity';

/** What Claude must answer with: one JSON object, nothing it says is acted on otherwise. */
export const DecisionSchema = z
  .object({
    action: z.enum(['reply', 'escalate', 'skip']),
    reply: z.string().max(2000).default(''),
    reason: z.string().max(500).default(''),
    summary: z.string().max(500).default(''),
    /** Shopee item ids of this shop's products to send as cards after the reply (from product search). */
    productIds: z.array(z.string().regex(/^\d+$/)).max(5).default([]),
  })
  .refine((d) => d.action !== 'reply' || d.reply.trim().length > 0, 'a reply needs text');
export type Decision = z.infer<typeof DecisionSchema>;

const n = z.number().default(0);
const ClaudeResultSchema = z.object({
  result: z.string().default(''),
  is_error: z.boolean().default(false),
  total_cost_usd: z.number().optional(),
  num_turns: z.number().optional(),
  usage: z.object({ input_tokens: n, cache_creation_input_tokens: n, cache_read_input_tokens: n, output_tokens: n }).optional(),
});

export interface ClaudeRun {
  text: string;
  isError: boolean;
  costUsd?: number;
  /** All tokens read and written over the run, cached reads included. */
  tokens?: number;
  turns?: number;
}

/** The final result of `claude -p --output-format json`. */
export function parseClaudeOutput(stdout: string): ClaudeRun {
  try {
    const r = ClaudeResultSchema.parse(JSON.parse(stdout));
    const u = r.usage;
    return {
      text: r.result,
      isError: r.is_error,
      ...(r.total_cost_usd === undefined ? {} : { costUsd: r.total_cost_usd }),
      ...(u ? { tokens: u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens + u.output_tokens } : {}),
      ...(r.num_turns === undefined ? {} : { turns: r.num_turns }),
    };
  } catch {
    return { text: '', isError: true };
  }
}

/** The last JSON object in Claude's answer (fenced or bare), validated; null when there is none. */
export function parseDecision(text: string): Decision | null {
  const fenced = [...text.matchAll(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/g)].map((m) => m[1]!);
  const bare = text.lastIndexOf('{') >= 0 ? [text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)] : [];
  for (const candidate of [...fenced.reverse(), ...bare]) {
    try {
      const d = DecisionSchema.safeParse(JSON.parse(candidate));
      if (d.success) return d.data;
    } catch {
      // not JSON: try the next candidate
    }
  }
  return null;
}

/**
 * Applies ShopDesk's deterministic checks to Claude's decision. They may only make it safer:
 * a reply becomes an escalation; an escalation or a skip never becomes a reply.
 */
export function finalAction(d: Decision, gate: GateResult, guard: GuardResult): { action: Decision['action']; why?: string } {
  if (d.action !== 'reply') return { action: d.action };
  if (gate.escalate) return { action: 'escalate', why: `nhạy cảm: ${gate.categories.join(', ') || gate.reasons.join(', ')}` };
  if (!guard.ok) return { action: 'escalate', why: `bị chặn: ${guard.reasons.join(', ')} (${guard.matches.join(', ')})` };
  return { action: 'reply' };
}
