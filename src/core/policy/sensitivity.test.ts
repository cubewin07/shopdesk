import { describe, expect, test } from 'vitest';
import { checkSensitivity, type GateInput } from './sensitivity';

const base: GateInput = { mode: 'auto', buyerTexts: [], linkedOrderStatuses: [] };
const gate = (over: Partial<GateInput>) => checkSensitivity({ ...base, ...over });

describe('checkSensitivity', () => {
  test('refund request without diacritics escalates as returns', () => {
    const r = gate({ buyerTexts: ['Em muốn HOAN TIEN'] });
    expect(r).toMatchObject({ escalate: true, reasons: ['sensitive_topic'], categories: ['returns'] });
  });

  test('freeship question escalates as discounts', () => {
    expect(gate({ buyerTexts: ['shop có freeship ko'] })).toMatchObject({ escalate: true, categories: ['discounts'] });
  });

  test('looks at every buyer message, not only the last', () => {
    expect(gate({ buyerTexts: ['hàng bị vỡ rồi', 'shop ơi'] })).toMatchObject({ escalate: true, categories: ['complaints'] });
  });

  test('harmless text passes', () => {
    expect(gate({ buyerTexts: ['áo này đẹp quá', 'size M còn không ạ'] })).toEqual({ escalate: false });
  });

  test('matches whole words only', () => {
    expect(gate({ buyerTexts: ['returned'] })).toEqual({ escalate: false });
  });

  test('draft_only mode escalates even harmless text', () => {
    expect(gate({ mode: 'draft_only', buyerTexts: ['chào shop'] })).toMatchObject({ escalate: true, reasons: ['draft_only'] });
  });

  test('a linked order in return or cancel status escalates', () => {
    expect(gate({ linkedOrderStatuses: ['shipping', 'return_refund'] })).toMatchObject({ escalate: true, reasons: ['order_status'] });
    expect(gate({ linkedOrderStatuses: ['cancel_requested'] })).toMatchObject({ escalate: true, reasons: ['order_status'] });
    expect(gate({ linkedOrderStatuses: ['completed'] })).toEqual({ escalate: false });
  });

  test('low confidence escalates', () => {
    expect(gate({ confidence: 'low' })).toMatchObject({ escalate: true, reasons: ['low_confidence'] });
    expect(gate({ confidence: 'high' })).toEqual({ escalate: false });
  });

  test('reports every reason and match', () => {
    const r = gate({ mode: 'draft_only', buyerTexts: ['lừa đảo, hủy đơn đi'], confidence: 'low' });
    expect(r).toMatchObject({ escalate: true, reasons: ['draft_only', 'sensitive_topic', 'low_confidence'] });
    if (r.escalate) {
      expect(r.categories).toEqual(['reputation', 'cancellations']);
      expect(r.matches).toEqual(['lừa đảo', 'hủy đơn']);
    }
  });
});
