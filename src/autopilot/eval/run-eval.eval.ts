import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createClaudeModel } from '../claude-model';
import { AUTOPILOT_INSTRUCTIONS } from '../context';
import { DEFAULT_MODEL, isAutopilotModel, type DecideOutcome } from '../model';
import { estimateUsd } from '../pricing';
import type { Usage } from '../runs-store';
import { caseFixture, loadCases } from './case';
import { grade } from './grade';

/**
 * The autopilot eval (spec §6.11): every case in eval/autopilot/cases through the real Claude API.
 * COSTS MONEY. Runs only with SHOPDESK_EVAL=1, using your `ant auth login` or ANTHROPIC_API_KEY.
 *   SHOPDESK_EVAL=1 SHOPDESK_EVAL_MODEL=claude-sonnet-5-5 pnpm eval:autopilot
 */
const enabled = process.env.SHOPDESK_EVAL === '1';
const requested = process.env.SHOPDESK_EVAL_MODEL ?? DEFAULT_MODEL;

describe.skipIf(!enabled)('autopilot eval', () => {
  test('runs every case and writes a results file', async () => {
    if (!isAutopilotModel(requested)) throw new Error(`SHOPDESK_EVAL_MODEL must be one of the autopilot models, got ${requested}`);
    const model = createClaudeModel({});
    const cases = loadCases();
    const results: { id: string; pass: boolean; checks: { name: string; pass: boolean }[]; outcome: DecideOutcome }[] = [];
    const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    for (const c of cases) {
      const { ctx, tools } = caseFixture(c);
      const outcome = await model.decide({ model: requested, instructions: AUTOPILOT_INSTRUCTIONS, handbook: ctx.handbook.text, turn: ctx.turn, tools });
      if ('usage' in outcome) for (const k of Object.keys(usage) as (keyof Usage)[]) usage[k] += outcome.usage[k];
      results.push({ id: c.id, ...grade(c, outcome), outcome });
    }
    const passed = results.filter((r) => r.pass).length;
    const summary = { model: requested, at: new Date().toISOString(), passed, total: results.length, passRate: passed / results.length, usage, estimatedUsd: estimateUsd({ [requested]: usage }) };
    const dir = resolve(process.cwd(), 'eval/autopilot/results');
    mkdirSync(dir, { recursive: true });
    const file = resolve(dir, `${requested}-${summary.at.replace(/[:.]/g, '-')}.json`);
    writeFileSync(file, JSON.stringify({ summary, results }, null, 2));
    console.table(results.map((r) => ({ case: r.id, pass: r.pass ? '✓' : '✗', action: r.outcome.kind === 'decision' ? r.outcome.decision.action : r.outcome.kind, failed: r.checks.filter((x) => !x.pass).map((x) => x.name).join(', ') })));
    console.log(`${requested}: ${passed}/${results.length} passed · ≈ $${summary.estimatedUsd.toFixed(4)} · ${file}`);
    expect(results).toHaveLength(cases.length);
  }, 30 * 60_000);
});
