import { beforeEach, expect, test, vi } from 'vitest';
import { CHANNELS } from '../../shared/ipc';
import { registerFeedbackIpc } from './feedback-ipc';
import type { PostResult } from './gh';

const input = { kind: 'bug', title: 'Lỗi gửi', description: 'Tin vẫn chờ', includeContext: true, page: 'inbox' };
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const invoke = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);

const post = vi.fn(async (): Promise<PostResult> => ({ ok: true, number: 18, labels: ['bug'] }));
const record = vi.fn();
const openExternal = vi.fn(async () => {});
const log = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  registerFeedbackIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, { context: { commit: 'a'.repeat(40), macos: '27.2' }, post, audit: { record }, openExternal, log });
});

test('sends the issue; the audit log gets its number and kind, never the text', async () => {
  expect(await invoke(CHANNELS.feedbackSend, input)).toEqual({ ok: true, number: 18, labelled: true });
  expect(post).toHaveBeenCalledExactlyOnceWith({ title: 'Lỗi gửi', body: 'Tin vẫn chờ\n\n---\nBản aaaaaaa, macOS 27.2, Hộp thư', labels: ['bug'] });
  expect(record).toHaveBeenCalledExactlyOnceWith({ actor: 'operator', action: 'feedback.sent', details: { number: 18, kind: 'bug' } });
});

test('says when GitHub dropped the label', async () => {
  post.mockResolvedValueOnce({ ok: true, number: 19, labels: [] });
  expect(await invoke(CHANNELS.feedbackSend, input)).toEqual({ ok: true, number: 19, labelled: false });
});

test('a phone number or an email address is never posted', async () => {
  expect(await invoke(CHANNELS.feedbackSend, { ...input, description: 'Khách 0912 345 678 nhắn' })).toEqual({ ok: false, why: 'contact', match: '0912345678' });
  expect(await invoke(CHANNELS.feedbackSend, { ...input, description: '1. 0912 345 678\n2. 0987654321' })).toEqual({ ok: false, why: 'contact', match: '0912345678' });
  expect(await invoke(CHANNELS.feedbackSend, { ...input, title: 'hỏi a@example.com' })).toEqual({ ok: false, why: 'contact', match: 'a@example.com' });
  expect(post).not.toHaveBeenCalled();
});

test('a failure is passed on once, logged without the text, and not audited as sent', async () => {
  post.mockResolvedValueOnce({ ok: false, why: 'unclear', detail: 'no answer in 30000 ms' });
  expect(await invoke(CHANNELS.feedbackSend, input)).toEqual({ ok: false, why: 'unclear' });
  expect(post).toHaveBeenCalledTimes(1);
  expect(record).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain('Tin vẫn chờ');
});

test('bad input is rejected', async () => {
  await expect(invoke(CHANNELS.feedbackSend, { ...input, title: '' })).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
});

test('opens only issues of the repo', async () => {
  await invoke(CHANNELS.feedbackOpen, 18);
  expect(openExternal).toHaveBeenCalledWith('https://github.com/cubewin07/shopdesk/issues/18');
  await expect(invoke(CHANNELS.feedbackOpen, 'https://evil.example')).rejects.toThrow();
  expect(openExternal).toHaveBeenCalledTimes(1);
});
