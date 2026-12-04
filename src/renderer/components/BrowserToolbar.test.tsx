// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { NavState } from '../../core/browser';
import { BrowserToolbar } from './BrowserToolbar';

afterEach(cleanup);

const state: NavState = { shopId: 's1', url: 'fake-seller://center/', title: 'T', canGoBack: false, canGoForward: true, loading: false };
const address = () => screen.getByTestId('nav-address') as HTMLInputElement;

test('back is disabled without history, forward sends a command', () => {
  const onCommand = vi.fn();
  render(<BrowserToolbar state={state} onCommand={onCommand} />);
  expect((screen.getByTestId('nav-back') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByTestId('nav-forward'));
  expect(onCommand).toHaveBeenCalledWith({ kind: 'forward' });
  fireEvent.click(screen.getByTestId('nav-home'));
  expect(onCommand).toHaveBeenCalledWith({ kind: 'home' });
});

test('stop replaces reload while loading', () => {
  const onCommand = vi.fn();
  const { rerender } = render(<BrowserToolbar state={state} onCommand={onCommand} />);
  fireEvent.click(screen.getByTestId('nav-reload'));
  expect(onCommand).toHaveBeenCalledWith({ kind: 'reload' });
  rerender(<BrowserToolbar state={{ ...state, loading: true }} onCommand={onCommand} />);
  expect(screen.queryByTestId('nav-reload')).toBeNull();
  fireEvent.click(screen.getByTestId('nav-stop'));
  expect(onCommand).toHaveBeenCalledWith({ kind: 'stop' });
});

test('typing an address and pressing Enter navigates', () => {
  const onCommand = vi.fn();
  render(<BrowserToolbar state={state} onCommand={onCommand} />);
  fireEvent.focus(address());
  fireEvent.change(address(), { target: { value: 'shopee.vn' } });
  fireEvent.keyDown(address(), { key: 'Enter' });
  expect(onCommand).toHaveBeenCalledWith({ kind: 'go', url: 'shopee.vn' });
});

test('the address follows navigation unless the user is editing', () => {
  const { rerender } = render(<BrowserToolbar state={state} onCommand={() => {}} />);
  expect(address().value).toBe('fake-seller://center/');
  rerender(<BrowserToolbar state={{ ...state, url: 'fake-seller://center/orders.html' }} onCommand={() => {}} />);
  expect(address().value).toBe('fake-seller://center/orders.html');
  fireEvent.focus(address());
  fireEvent.change(address(), { target: { value: 'đang gõ' } });
  rerender(<BrowserToolbar state={{ ...state, url: 'fake-seller://center/x' }} onCommand={() => {}} />);
  expect(address().value).toBe('đang gõ');
});

test('a rejected address reverts and shows the error', async () => {
  const onCommand = vi.fn(async () => {
    throw new Error('invalid address');
  });
  render(<BrowserToolbar state={state} onCommand={onCommand} />);
  fireEvent.focus(address());
  fireEvent.change(address(), { target: { value: 'javascript:x' } });
  fireEvent.keyDown(address(), { key: 'Enter' });
  expect(await screen.findByText('Địa chỉ không hợp lệ')).toBeTruthy();
  expect(address().value).toBe('fake-seller://center/');
});
