// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { MarkdownPreview } from './MarkdownPreview';
import { SHOP_INFO_END, SHOP_INFO_START } from './shop-info';

afterEach(cleanup);

describe('MarkdownPreview', () => {
  test('renders headings, bullet/numbered lists, paragraphs and bold inline text', () => {
    const md = [
      '# Quy định chung',
      '',
      'Luôn chào khách bằng **Dạ … ạ** lịch sự.',
      '',
      '## Thông tin shop',
      '- **Giờ trả lời tin:** 8h–22h',
      '- **Chính sách đổi trả:** Đổi mới trong 7 ngày',
      '  Quay video mở hộp',
      '',
      '### Quy trình 3 bước',
      '1. Hỏi khách kích thước chảo',
      '2. Kiểm tra **tồn kho**',
    ].join('\n');

    render(<MarkdownPreview content={md} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Quy định chung' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Thông tin shop' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Quy trình 3 bước' })).toBeTruthy();

    const bolds = screen.getAllByText((_, el) => el?.tagName === 'STRONG').map((el) => el.textContent);
    expect(bolds).toEqual(['Dạ … ạ', 'Giờ trả lời tin:', 'Chính sách đổi trả:', 'tồn kho']);

    const lists = screen.getAllByRole('list');
    expect(lists[0]?.tagName).toBe('UL');
    expect(lists[1]?.tagName).toBe('OL');
    expect(screen.getByText(/Quay video mở hộp/)).toBeTruthy();
  });

  test('strips shop-info comment markers and escapes raw HTML safely', () => {
    const md = `${SHOP_INFO_START}\n## Thông tin shop\n- **Ghi chú:** <script>alert(1)</script>\n${SHOP_INFO_END}`;
    const { container } = render(<MarkdownPreview content={md} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).not.toContain(SHOP_INFO_START);
    expect(container.textContent).not.toContain(SHOP_INFO_END);
  });

  test('shows empty state for blank or comment-only content', () => {
    const { rerender } = render(<MarkdownPreview content="" />);
    expect(screen.getByText('Chưa có nội dung để xem trước.')).toBeTruthy();

    rerender(<MarkdownPreview content={`${SHOP_INFO_START}\n${SHOP_INFO_END}`} />);
    expect(screen.getByText('Chưa có nội dung để xem trước.')).toBeTruthy();
  });
});
