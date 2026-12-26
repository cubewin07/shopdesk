import { expect, test } from 'vitest';
import { workHold } from './work-hold';

function setup() {
  const calls: string[] = [];
  let finishClaude: () => void = () => {};
  const idle = new Promise<void>((r) => (finishClaude = r));
  const w = workHold({
    claude: { stop: () => void calls.push('claude stop'), idle: () => idle, start: () => void calls.push('claude start') },
    sending: { hold: async () => void calls.push('hold'), resume: () => void calls.push('resume') },
  });
  return { w, calls, finishClaude: () => finishClaude() };
}

test('Claude finishes before sending is held', async () => {
  const s = setup();
  const held = s.w.hold();
  expect(s.calls).toEqual(['claude stop']);
  s.finishClaude();
  await held;
  expect(s.calls).toEqual(['claude stop', 'hold']);
});

test('a hold given up while Claude was still writing never stops sending later', async () => {
  const s = setup();
  const held = s.w.hold();
  s.w.resume();
  s.finishClaude();
  await held;
  expect(s.calls).toEqual(['claude stop', 'resume', 'claude start']);
});
