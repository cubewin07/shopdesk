import { afterEach, describe, expect, test } from 'vitest';
import { ordersForClaude } from '../core/orders/orders-for-claude';
import { replyFixture } from '../core/replies/test-helpers';
import { createClaudeModel } from './claude-model';
import { authError, decisionMessage, message, startFakeMessagesApi, type FakeMessagesApi } from './fake-messages-api';
import { lookupTools } from './lookup-tools';
import type { DecideRequest } from './model';

const KEY = 'sk-ant-test-0123456789abcdefghijKLMN';
const DECISION = { action: 'reply', text: 'Dạ còn size M ạ', category: '', reason: 'in stock', confidence: 'high' };

let api: FakeMessagesApi;
afterEach(() => api?.close());

const request = (over: Partial<DecideRequest> = {}): DecideRequest => {
  const f = replyFixture();
  f.products.upsert(f.shop.id, { platformProductId: 'p1', name: 'ÁO THUN', variants: [{ name: 'M', price: 129000, stock: 2 }] });
  return { model: 'claude-opus-5-6', instructions: 'INSTRUCTIONS', handbook: 'HANDBOOK', turn: 'TURN', tools: lookupTools(f.shop.id, { ...f, orders: ordersForClaude(f.orders) }, 'c'), ...over };
};

const model = async () => {
  api = await startFakeMessagesApi();
  return createClaudeModel({ apiKey: KEY, baseURL: api.baseURL, maxRetries: 0 });
};

describe('createClaudeModel', () => {
  test('sends model, adaptive thinking, medium effort, structured format and cached handbook', async () => {
    const m = await model();
    api.script(() => ({ json: decisionMessage(DECISION) }));
    await m.decide(request());
    const { body, headers } = api.requests[0]!;
    expect(body).toMatchObject({
      model: 'claude-opus-5-6',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
      fallbacks: 'default',
      system: [
        { type: 'text', text: 'INSTRUCTIONS' },
        { type: 'text', text: 'HANDBOOK', cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: 'TURN' }],
    });
    expect(body.tool_choice).toBeUndefined();
    expect(body.tools.map((t: { name: string }) => t.name)).toContain('search_products');
    expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
  });

  test('haiku sends no fallbacks', async () => {
    const m = await model();
    api.script(() => ({ json: decisionMessage(DECISION, { model: 'claude-haiku-5-5' }) }));
    await m.decide(request({ model: 'claude-haiku-5-5' }));
    expect(api.requests[0]!.body.fallbacks).toBeUndefined();
    expect(api.requests[0]!.headers['anthropic-beta'] ?? '').not.toContain('server-side-fallback');
  });

  test('runs lookup tools and returns the decision', async () => {
    const m = await model();
    api.script((_body, i) =>
      i === 0 ? { json: message([{ type: 'tool_use', id: 'tu_1', name: 'search_products', input: { query: 'áo thun' } }]) } : { json: decisionMessage(DECISION, { model: 'claude-opus-4-8' }) },
    );
    const out = await m.decide(request());
    expect(out).toMatchObject({ kind: 'decision', decision: DECISION, servedBy: 'claude-opus-4-8', usage: { input: 200, output: 40, cacheRead: 100, cacheWrite: 20 } });
    if (out.kind !== 'decision') throw new Error('unreachable');
    expect(out.toolCalls).toEqual([{ name: 'search_products', input: { query: 'áo thun' }, output: expect.stringContaining('129000') }]);
    const second = api.requests[1]!.body;
    expect(second.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' });
  });

  test('refusal stop reason → refused', async () => {
    const m = await model();
    api.script(() => ({ json: message([], { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: null } }) }));
    expect(await m.decide(request())).toMatchObject({ kind: 'refused', category: 'cyber', servedBy: 'claude-opus-5-6' });
  });

  test('unparseable or schema-invalid text → invalid', async () => {
    const m = await model();
    api.script((_b, i) => ({ json: i === 0 ? message([{ type: 'text', text: 'not json' }]) : decisionMessage({ ...DECISION, action: 'send_now' }) }));
    expect(await m.decide(request())).toMatchObject({ kind: 'invalid' });
    expect(await m.decide(request())).toMatchObject({ kind: 'invalid' });
  });

  test('max_tokens stop reason → invalid', async () => {
    const m = await model();
    api.script(() => ({ json: message([{ type: 'text', text: '{"action":' }], { stop_reason: 'max_tokens' }) }));
    expect(await m.decide(request())).toMatchObject({ kind: 'invalid', detail: 'max_tokens' });
  });

  test('output that never matched the schema → invalid', async () => {
    const m = await model();
    api.script(() => ({ json: message([{ type: 'text', text: '{"action":"reply","te' }], { stop_reason: 'schema_enforcement_failed' }) }));
    expect(await m.decide(request())).toMatchObject({ kind: 'invalid', detail: 'schema_enforcement_failed' });
  });

  test('401 → auth, 429 → rate_limit, 500 → server, 400 → bad_request', async () => {
    const m = await model();
    const err = (status: number, type: string) => ({ status, headers: { 'retry-after': '0' }, json: { type: 'error', error: { type, message: 'x' } } });
    const answers = [authError(), err(429, 'rate_limit_error'), err(500, 'api_error'), err(400, 'invalid_request_error')];
    api.script((_b, i) => answers[i]!);
    const kinds = [];
    for (let i = 0; i < answers.length; i++) kinds.push(await m.decide(request()));
    expect(kinds.map((k) => (k.kind === 'error' ? k.error : k.kind))).toEqual(['auth', 'rate_limit', 'server', 'bad_request']);
  });

  test('connection refused → network', async () => {
    api = await startFakeMessagesApi();
    const baseURL = api.baseURL;
    await api.close();
    const m = createClaudeModel({ apiKey: KEY, baseURL, maxRetries: 0 });
    expect(await m.decide(request())).toEqual({ kind: 'error', error: 'network' });
    expect(await m.verifyKey()).toBe('network');
    api = await startFakeMessagesApi();
  });

  test('the api key never appears in an outcome', async () => {
    const m = await model();
    api.script((_b, i) => (i === 0 ? authError() : { json: decisionMessage(DECISION) }));
    const outs = [await m.decide(request()), await m.decide(request())];
    expect(JSON.stringify(outs)).not.toContain(KEY);
  });

  test('verifyKey: 200 → ok, 401 → auth', async () => {
    const m = await model();
    expect(await m.verifyKey()).toBe('ok');
    expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/v1/models/claude-opus-5-6' });
    api.modelsStatus(401);
    expect(await m.verifyKey()).toBe('auth');
  });
});
