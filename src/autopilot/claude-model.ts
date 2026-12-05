import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat, betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { DecisionSchema } from './decision';
import { DEFAULT_MODEL, type DecideOutcome, type DecisionModel, type ModelError, type ToolCall } from './model';
import type { Usage } from './runs-store';

/** Server-side refusal fallbacks (spec §6.11); Haiku has none, so it never gets the parameter. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const errorKind = (err: unknown): ModelError => {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'auth';
  if (err instanceof Anthropic.RateLimitError) return 'rate_limit';
  if (err instanceof Anthropic.APIConnectionError) return 'network';
  if (err instanceof Anthropic.InternalServerError) return 'server';
  if (err instanceof Anthropic.BadRequestError) return 'bad_request';
  return 'unknown';
};

export interface ClaudeModel extends DecisionModel {
  /** A free call that proves the key works. */
  verifyKey(): Promise<'ok' | 'auth' | 'network'>;
}

/**
 * The only place ShopDesk talks to the Claude API. One run = one tool-runner loop over the shop's
 * read-only lookup tools, ending in a structured decision. Errors come back as codes, never as
 * messages, so nothing here can leak the key.
 */
/** Without `apiKey` the SDK resolves credentials itself (ANTHROPIC_API_KEY or an `ant auth login` profile): the eval uses that. */
export function createClaudeModel(opts: { apiKey?: string; baseURL?: string; maxRetries?: number }): ClaudeModel {
  const client = new Anthropic({ apiKey: opts.apiKey, baseURL: opts.baseURL, maxRetries: opts.maxRetries ?? 2 });

  return {
    async verifyKey() {
      try {
        await client.models.retrieve(DEFAULT_MODEL);
        return 'ok';
      } catch (err) {
        return errorKind(err) === 'auth' ? 'auth' : 'network';
      }
    },

    async decide(req) {
      const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      const toolCalls: ToolCall[] = [];
      const fallback = req.model === 'claude-haiku-5-5' ? {} : { betas: [FALLBACK_BETA], fallbacks: 'default' as const };
      try {
        const runner = client.beta.messages.toolRunner({
          model: req.model,
          max_tokens: 16000,
          max_iterations: 6,
          thread: false,
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium', format: betaZodOutputFormat(DecisionSchema) },
          system: [
            { type: 'text', text: req.instructions },
            { type: 'text', text: req.handbook, cache_control: { type: 'ephemeral' } },
          ],
          tools: req.tools.map((t) =>
            betaZodTool({
              name: t.name,
              description: t.description,
              inputSchema: t.input,
              run: (input) => {
                const output = t.run(input);
                toolCalls.push({ name: t.name, input, output });
                return output;
              },
            }),
          ),
          messages: [{ role: 'user', content: req.turn }],
          ...fallback,
        });
        let last: Anthropic.Beta.Messages.BetaMessage | null = null;
        for await (const message of runner) {
          usage.input += message.usage.input_tokens;
          usage.output += message.usage.output_tokens;
          usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
          usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
          last = message;
        }
        if (!last) return { kind: 'invalid', detail: 'no_message', usage };
        if (last.stop_reason === 'refusal') return { kind: 'refused', category: last.stop_details?.category ?? null, servedBy: last.model, usage };
        if (last.stop_reason !== 'end_turn') return { kind: 'invalid', detail: last.stop_reason ?? 'unknown', usage };
        const text = last.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return { kind: 'invalid', detail: 'not_json', usage };
        }
        const decision = DecisionSchema.safeParse(parsed);
        if (!decision.success) return { kind: 'invalid', detail: 'schema', usage };
        return { kind: 'decision', decision: decision.data, servedBy: last.model, usage, toolCalls };
      } catch (err) {
        return { kind: 'error', error: errorKind(err) } satisfies DecideOutcome;
      }
    },
  };
}
