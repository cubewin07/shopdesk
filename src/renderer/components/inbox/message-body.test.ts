import { expect, test } from 'vitest';
import { messageBody } from './message-body';

test('a special message with text is just its text; without any, it is named', () => {
  expect(messageBody('other', 'Đơn của bạn đã được giao')).toBe('Đơn của bạn đã được giao');
  expect(messageBody('other', null)).toBe('Tin nhắn đặc biệt');
});

test('photos and cards keep their label, which says what the text is', () => {
  expect(messageBody('image', null)).toBe('Hình ảnh');
  expect(messageBody('product_card', 'Chảo 28cm')).toBe('Thẻ sản phẩm: Chảo 28cm');
  expect(messageBody('text', 'Còn hàng không shop?')).toBe('Còn hàng không shop?');
});
