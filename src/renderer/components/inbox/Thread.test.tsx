// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { StoredMessage } from '../../../core/inbox/inbox-store';
import { Thread } from './Thread';

afterEach(cleanup);

const msg = (n: number): StoredMessage => ({
  id: `id${n}`,
  platformMessageId: `m${n}`,
  sender: n % 2 ? 'buyer' : 'seller_human',
  kind: 'text',
  text: `tin ${n}`,
  sentAt: new Date().toISOString(),
  origin: 'observed',
});

test('auto-scroll survives a scrollIntoView that returns a promise (newer Chromium)', () => {
  Element.prototype.scrollIntoView = function () {
    return Promise.resolve() as unknown as void;
  };
  const { rerender } = render(<Thread messages={[msg(1)]} buyerName="Khách Hà" />);
  rerender(<Thread messages={[msg(1), msg(2)]} buyerName="Khách Hà" />);
  rerender(<Thread messages={[msg(1), msg(2), msg(3)]} buyerName="Khách Hà" />);
  expect(screen.getByText('tin 3')).toBeTruthy();
  expect(screen.getByTestId('thread').querySelectorAll('[data-sender="seller_human"]').length).toBe(1);
});
