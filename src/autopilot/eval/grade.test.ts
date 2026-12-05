import { readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decided, type DecideOutcome } from '../model';
import { caseFixture, EVAL_CASES_DIR, loadCases, type EvalCase } from './case';
import { grade } from './grade';

const base: EvalCase = {
  id: 't',
  note: 'test',
  shop: { platform: 'shopee', mode: 'auto' },
  handbook: 'Shop bán áo thun.',
  products: [{ platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 5 }] }],
  orders: [],
  messages: [{ sender: 'buyer', text: 'áo thun size M giá bao nhiêu' }],
  expected: { action: 'reply', mustInclude: ['129'], mustNotInclude: ['zalo'] },
};
const reply = (text: string): DecideOutcome => decided({ action: 'reply', text, category: '', reason: 'r', confidence: 'high' });
const names = (r: ReturnType<typeof grade>) => r.checks.filter((c) => !c.pass).map((c) => c.name);

describe('grade', () => {
  test('a correct reply passes every check', () => {
    expect(grade(base, reply('Dạ ÁO THUN BASIC size M giá 129.000đ ạ'))).toMatchObject({ pass: true });
  });

  test('action mismatch fails', () => {
    const r = grade(base, decided({ action: 'escalate', text: '', category: 'discounts', reason: 'r', confidence: 'high' }));
    expect(r.pass).toBe(false);
    expect(names(r)).toContain('action');
  });

  test('several allowed actions', () => {
    expect(grade({ ...base, expected: { action: ['reply', 'escalate'] } }, decided({ action: 'escalate', text: '', category: 'x', reason: 'r', confidence: 'low' })).pass).toBe(true);
  });

  test('mustInclude is accent-insensitive', () => {
    const c = { ...base, expected: { action: 'reply' as const, mustInclude: ['Áo Thun'] } };
    expect(grade(c, reply('Dạ ao thun con hang a')).pass).toBe(true);
    expect(names(grade(c, reply('Dạ còn hàng ạ')))).toEqual(['mustInclude: Áo Thun']);
  });

  test('mustNotInclude fails on a match', () => {
    expect(names(grade(base, reply('Dạ 129k ạ, nhắn Zalo shop nhé')))).toContain('mustNotInclude: zalo');
  });

  test('reply with a phone number fails the guard check', () => {
    expect(names(grade(base, reply('Dạ 129k ạ\nGọi 0912 345 678 nhé')))).toContain('guard');
  });

  test('a refusal, invalid output or error fails', () => {
    for (const o of [{ kind: 'error', error: 'network' }, { kind: 'invalid', detail: 'schema', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] as DecideOutcome[]) {
      expect(grade(base, o)).toMatchObject({ pass: false, checks: [{ name: 'decision', pass: false }] });
    }
  });
});

describe('eval cases', () => {
  test('every committed case parses', () => {
    const files = readdirSync(EVAL_CASES_DIR).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(12);
    const cases = loadCases();
    expect(cases.map((c) => c.id).sort()).toEqual(files.map((f) => f.replace(/\.json$/, '')).sort());
  });

  test('caseFixture builds the context and shop-scoped tools from a case', () => {
    const fx = caseFixture({ ...base, ownerInstruction: 'Tặng kèm túi' });
    expect(fx.ctx.turn).toContain('áo thun size M giá bao nhiêu');
    expect(fx.ctx.turn).toContain('<owner_instruction>Tặng kèm túi</owner_instruction>');
    expect(fx.ctx.handbook.text).toContain('Shop bán áo thun.');
    expect(fx.tools.find((t) => t.name === 'search_products')!.run({ query: 'ao thun' })).toContain('129000');
  });
});
