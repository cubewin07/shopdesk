import { expect, test } from 'vitest';
import { AUTOPILOT_MODELS, DEFAULT_MODEL, currentModel } from './model';

test('the offered models, best first', () => {
  expect(AUTOPILOT_MODELS).toEqual(['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5']);
  expect(DEFAULT_MODEL).toBe('claude-opus-5-6');
});

test('a saved choice moves to its successor, never to a dearer model', () => {
  expect(currentModel('claude-sonnet-5-5')).toBe('claude-sonnet-5-6');
  expect(currentModel('claude-opus-5-5')).toBe('claude-opus-5-6');
  expect(currentModel('claude-haiku-5-5')).toBe('claude-haiku-5-5');
});

test('nothing saved, or an unknown model → the default', () => {
  expect(currentModel(null)).toBe(DEFAULT_MODEL);
  expect(currentModel('gpt-4')).toBe(DEFAULT_MODEL);
});
