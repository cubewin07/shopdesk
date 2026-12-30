// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { RulesLine } from './RulesLine';

afterEach(cleanup);
const field = () => document.querySelector<HTMLInputElement>('[data-testid="rule-tolerance"]');

test('what is typed the moment the rules appear stays', async () => {
  const box = document.body.appendChild(document.createElement('div'));
  const typed = new Promise<HTMLInputElement>((resolve) => {
    // Called as soon as the field is in the page, before React runs its effects.
    const watch = new MutationObserver(() => {
      const input = field();
      if (!input) return;
      watch.disconnect();
      fireEvent.change(input, { target: { value: '7000' } });
      resolve(input);
    });
    watch.observe(box, { childList: true, subtree: true });
  });
  const root = createRoot(box);
  // Outside act, like a page that has just loaded.
  root.render(<RulesLine rules={{ tolerance: 1000, overdueDays: 14 }} onChanged={() => {}} />);
  expect((await typed).value).toBe('7000');
  act(() => root.unmount());
  box.remove();
});

test('a new value of one rule leaves what is being typed in the other', () => {
  const { rerender } = render(<RulesLine rules={{ tolerance: 1000, overdueDays: 14 }} onChanged={() => {}} />);
  fireEvent.change(screen.getByTestId('rule-tolerance'), { target: { value: '7000' } });
  rerender(<RulesLine rules={{ tolerance: 1000, overdueDays: 21 }} onChanged={() => {}} />);
  expect((screen.getByTestId('rule-overdueDays') as HTMLInputElement).value).toBe('21');
  expect(field()!.value).toBe('7000');
});
