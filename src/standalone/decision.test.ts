import { describe, expect, test } from 'vitest';
import { finalAction, parseClaudeOutput, parseDecision } from './decision';

describe('parseClaudeOutput', () => {
  test('reads the result text and cost from `claude -p --output-format json`', () => {
    const out = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'hi', total_cost_usd: 0.012 });
    expect(parseClaudeOutput(out)).toEqual({ text: 'hi', costUsd: 0.012, isError: false });
  });
  test('adds up the tokens Claude read and wrote (cache included)', () => {
    const usage = { input_tokens: 10, cache_creation_input_tokens: 2000, cache_read_input_tokens: 30000, output_tokens: 300 };
    const out = JSON.stringify({ type: 'result', is_error: false, result: 'hi', total_cost_usd: 0.01, num_turns: 3, usage });
    expect(parseClaudeOutput(out)).toMatchObject({ tokens: 32310, turns: 3 });
  });
  test('garbage is an error, not a throw', () => {
    expect(parseClaudeOutput('not json')).toEqual({ text: '', isError: true });
  });
});

describe('parseDecision', () => {
  test('takes the JSON object out of a fenced block', () => {
    const d = parseDecision('Đã đọc.\n```json\n{"action":"reply","reply":"Dạ shop chào anh/chị ạ","reason":"chào hỏi","summary":"khách chào"}\n```');
    expect(d).toEqual({ action: 'reply', reply: 'Dạ shop chào anh/chị ạ', reason: 'chào hỏi', summary: 'khách chào', productIds: [] });
  });
  test('takes a bare JSON object with text around it', () => {
    expect(parseDecision('ok {"action":"skip","reason":"đã trả lời"} xong')?.action).toBe('skip');
  });
  test('anything else is null', () => {
    expect(parseDecision('{"action":"send_money"}')).toBeNull();
    expect(parseDecision('no json here')).toBeNull();
    expect(parseDecision('{"action":"reply","reply":""}')).toBeNull();
  });
});

describe('finalAction (may only make things safer)', () => {
  const reply = { action: 'reply' as const, reply: 'Dạ', reason: '', summary: '', productIds: [] };
  const ok = { ok: true as const };
  test('a reply stays a reply when gate and guard pass', () => {
    expect(finalAction(reply, { escalate: false }, ok)).toEqual({ action: 'reply' });
  });
  test('the sensitivity gate turns a reply into an escalation', () => {
    expect(finalAction(reply, { escalate: true, reasons: ['sensitive_topic'], categories: ['refund'], matches: ['hoàn tiền'] }, ok)).toEqual({ action: 'escalate', why: 'nhạy cảm: refund' });
  });
  test('the content guard turns a reply into an escalation', () => {
    expect(finalAction(reply, { escalate: false }, { ok: false, reasons: ['banned_word'], matches: ['zalo'] })).toEqual({ action: 'escalate', why: 'bị chặn: banned_word (zalo)' });
  });
  test('escalate and skip are never turned into a reply', () => {
    expect(finalAction({ ...reply, action: 'escalate' }, { escalate: false }, ok)).toEqual({ action: 'escalate' });
    expect(finalAction({ ...reply, action: 'skip' }, { escalate: false }, ok)).toEqual({ action: 'skip' });
  });

  test('product ids must be digits; at most 5', () => {
    expect(parseDecision('{"action":"reply","reply":"Dạ","productIds":["123"]}')?.productIds).toEqual(['123']);
    expect(parseDecision('{"action":"reply","reply":"Dạ","productIds":["https://shopee.vn/x"]}')).toBeNull();
  });
});
