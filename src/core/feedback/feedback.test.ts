import { expect, test } from 'vitest';
import { buildIssue, contextLine, FeedbackInput } from './feedback';

const input: FeedbackInput = { kind: 'bug', title: 'Không gửi được tin', description: 'Em bấm Gửi nhưng tin vẫn chờ', includeContext: true, page: 'inbox' };
const context = { commit: '17f175d'.padEnd(40, '0'), macos: '27.2' };

test('each kind has its label', () => {
  expect(buildIssue(input, context).labels).toEqual(['bug']);
  expect(buildIssue({ ...input, kind: 'change' }, context).labels).toEqual(['change']);
  expect(buildIssue({ ...input, kind: 'feature' }, context).labels).toEqual(['enhancement']);
});

test('the body is the description, then the context line when asked for', () => {
  const issue = buildIssue(input, context);
  expect(issue.title).toBe('Không gửi được tin');
  expect(issue.body).toBe('Em bấm Gửi nhưng tin vẫn chờ\n\n---\nBản 17f175d, macOS 27.2, Hộp thư');
  expect(buildIssue({ ...input, includeContext: false }, context).body).toBe('Em bấm Gửi nhưng tin vẫn chờ');
});

test('the context line copes with an unknown version and no page', () => {
  expect(contextLine({ commit: null, macos: '27.2' }, null)).toBe('Không rõ bản, macOS 27.2');
  expect(contextLine(context, 'shopee')).toBe('Bản 17f175d, macOS 27.2, Trang shop Shopee');
});

test('an @ in the text cannot notify someone on GitHub', () => {
  expect(buildIssue({ ...input, description: 'hỏi @someone nhé', includeContext: false }, context).body).toBe('hỏi @\u200bsomeone nhé');
});

test('input is trimmed and checked', () => {
  expect(FeedbackInput.parse({ ...input, title: '  Lỗi  ' }).title).toBe('Lỗi');
  for (const bad of [{ title: ' ' }, { title: 'x'.repeat(121) }, { description: '' }, { description: 'x'.repeat(5001) }, { kind: 'other' }, { page: 'Shop của bố' }]) {
    expect(FeedbackInput.safeParse({ ...input, ...bad }).success).toBe(false);
  }
});
