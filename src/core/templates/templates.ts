import { parse } from 'yaml';
import { z } from 'zod';
import raw from '../../../config/templates/quick-replies.vi.yaml?raw';
import { normalizeVi } from '../policy/normalize';
import { containsWord } from '../policy/word-match';

const TemplateSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+$/),
  group: z.string(),
  question: z.string(),
  triggers: z.array(z.string().min(2)).min(1),
  text: z.string().min(1),
  escalate: z.boolean().default(false),
  greeting: z.boolean().default(false),
});
export type QuickReply = z.infer<typeof TemplateSchema>;

export interface TemplateMatch {
  id: string;
  text: string;
  /** Owner-only template (complaints, returns, stock): never sent without the owner. */
  escalate: boolean;
}

/** Longer buyer texts are real questions for Claude, not quick-reply material. */
const MAX_BUYER_CHARS = 200;

let cache: QuickReply[] | null = null;
export function loadTemplates(): QuickReply[] {
  cache ??= z.object({ templates: z.array(TemplateSchema) }).parse(parse(raw)).templates;
  return cache;
}

/**
 * The single owner-approved quick reply that answers these buyer messages, or null.
 * Exactly one non-greeting template must match; a greeting template is used only when nothing else matched.
 * Ambiguous or long questions return null so Claude handles them.
 */
export function matchTemplate(buyerTexts: string[], templates: QuickReply[] = loadTemplates()): TemplateMatch | null {
  const joined = buyerTexts.join('\n');
  if (!joined.trim() || joined.length > MAX_BUYER_CHARS) return null;
  const text = normalizeVi(joined);
  const hits = templates.filter((t) => t.triggers.some((trigger) => containsWord(text, trigger)));
  const questions = hits.filter((t) => !t.greeting);
  const pick = questions.length === 1 ? questions[0] : questions.length === 0 && hits.length === 1 ? hits[0] : undefined;
  return pick ? { id: pick.id, text: pick.text, escalate: pick.escalate } : null;
}
