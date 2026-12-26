import type { Decision } from './decision';
import type { LookupTool } from './lookup-tools';
import type { Usage } from './runs-store';

export const AUTOPILOT_MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'] as const;
export type AutopilotModel = (typeof AUTOPILOT_MODELS)[number];
export const DEFAULT_MODEL: AutopilotModel = 'claude-opus-5-6';

/** Models ShopDesk used to offer → what replaced them, at the same price. */
const SUCCESSORS: Record<string, AutopilotModel> = { 'claude-opus-5-5': 'claude-opus-5-6', 'claude-sonnet-5-5': 'claude-sonnet-5-6' };

export const isAutopilotModel = (m: string | null): m is AutopilotModel => (AUTOPILOT_MODELS as readonly string[]).includes(m ?? '');

/** The model to use for a saved setting, which an older version may have written. */
export const currentModel = (saved: string | null): AutopilotModel => (isAutopilotModel(saved) ? saved : (SUCCESSORS[saved ?? ''] ?? DEFAULT_MODEL));

export interface DecideRequest {
  model: AutopilotModel;
  instructions: string;
  handbook: string;
  turn: string;
  tools: LookupTool[];
}

export type ToolCall = { name: string; input: unknown; output: string };
export type ModelError = 'auth' | 'rate_limit' | 'network' | 'server' | 'bad_request' | 'unknown';

export type DecideOutcome =
  | { kind: 'decision'; decision: Decision; servedBy: string; usage: Usage; toolCalls: ToolCall[] }
  | { kind: 'refused'; category: string | null; servedBy: string; usage: Usage }
  | { kind: 'invalid'; detail: string; usage: Usage }
  | { kind: 'error'; error: ModelError };

/** Whatever turns a run's context into a decision: the Claude API, or a fake in tests. */
export interface DecisionModel {
  decide(req: DecideRequest): Promise<DecideOutcome>;
}

/** Scripted decisions for tests; records every request. */
export class FakeDecisionModel implements DecisionModel {
  readonly requests: DecideRequest[] = [];
  private readonly queue: (DecideOutcome | ((req: DecideRequest) => DecideOutcome | Promise<DecideOutcome>))[] = [];
  fallback: DecideOutcome | null = null;

  push(...outcomes: (DecideOutcome | ((req: DecideRequest) => DecideOutcome | Promise<DecideOutcome>))[]): this {
    this.queue.push(...outcomes);
    return this;
  }

  async decide(req: DecideRequest): Promise<DecideOutcome> {
    this.requests.push(req);
    const next = this.queue.shift() ?? this.fallback;
    if (!next) throw new Error('FakeDecisionModel: no scripted outcome');
    return typeof next === 'function' ? next(req) : next;
  }
}

export const ZERO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** A decision outcome for tests. */
export const decided = (decision: Decision, over: Partial<Extract<DecideOutcome, { kind: 'decision' }>> = {}): DecideOutcome => ({
  kind: 'decision',
  decision,
  servedBy: 'claude-opus-5-6',
  usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 },
  toolCalls: [],
  ...over,
});
