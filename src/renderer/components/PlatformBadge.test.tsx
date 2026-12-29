// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PLATFORMS } from '../../core/domain';
import { PlatformBadge } from './PlatformBadge';

afterEach(cleanup);

test('every platform has a mark and a colour of its own', () => {
  const marks = PLATFORMS.map((platform) => {
    const el = render(<PlatformBadge platform={platform} />).container.firstElementChild!;
    return { shape: el.innerHTML, colour: /\btext-(shopee|tiktok|lazada|test|store)\b/.exec(el.className)?.[1] };
  });
  expect(new Set(marks.map((m) => m.shape)).size).toBe(PLATFORMS.length);
  expect(marks.map((m) => m.colour).sort()).toEqual(['lazada', 'shopee', 'store', 'test', 'tiktok']);
});
