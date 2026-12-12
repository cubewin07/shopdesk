// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { SapoInfo, ShopDeskApi } from '../../shared/ipc';
import { SapoSettings } from './SapoSettings';

afterEach(cleanup);

function mount(info: SapoInfo) {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  window.shopdesk = { sapo: { info: vi.fn(async () => info) } } as unknown as ShopDeskApi;
  render(<SapoSettings />);
  return { writeText };
}

test('dry run is stated plainly and the token stays hidden until asked', async () => {
  mount({ enabled: true, port: 47820, dryRun: true, token: 'SAPO-SECRET' });
  expect((await screen.findByTestId('sapo-status')).textContent).toContain('KHÔNG gửi cho khách');
  expect(screen.getByTestId('sapo-connection').textContent).toContain('http://127.0.0.1:47820');
  expect(screen.getByTestId('sapo-connection').textContent).not.toContain('SAPO-SECRET');
  fireEvent.click(screen.getByTestId('sapo-reveal'));
  expect(screen.getByTestId('sapo-connection').textContent).toContain('SAPO-SECRET');
});

test('copy puts the token on the clipboard', async () => {
  const { writeText } = mount({ enabled: true, port: 47820, dryRun: false, token: 'SAPO-SECRET' });
  expect((await screen.findByTestId('sapo-status')).textContent).toContain('gửi thật');
  await act(async () => fireEvent.click(screen.getByTestId('sapo-copy')));
  expect(writeText).toHaveBeenCalledWith('SAPO-SECRET');
});
