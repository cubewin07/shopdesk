import { expect, test } from 'vitest';
import { complaintsIn, questionsIn } from './topics';

test.each([
  ['Giao hàng chậm quá, đợi lâu', ['delivery']],
  ['chong dinh kem, dung 2 tuan la bong troc', ['quality']],
  ['Hộp móp méo, nắp bị vỡ', ['packaging']],
  ['Đặt size 24 mà GIAO NHẦM size 20, thiếu vung', ['wrong_item']],
  ['Nhắn tin shop không trả lời', ['service']],
  ['Giao lâu mà nồi còn bị móp, xước', ['delivery', 'quality', 'packaging']],
])('complaint: %s', (text, topics) => expect(complaintsIn(text)).toEqual(topics));

test.each([
  'Hộp không bị móp, nồi đẹp',
  'Vỏ hộp đẹp, vợ mình thích lắm',
  'Dễ lau chùi, cảm ơn bạn',
  'Chăm sóc khách tốt, chống dính tốt',
  'Tạm được',
  '',
])('no complaint: %s', (text) => expect(complaintsIn(text)).toEqual([]));

test.each([
  ['Nồi này dùng bếp từ được không shop', ['induction']],
  ['phi ship bao nhieu vay', ['shipping_fee']],
  ['Chảo 28 còn hàng không, giá bao nhiêu ạ', ['price', 'stock']],
  ['Đơn của chị bao giờ giao vậy?', ['delivery_time', 'order_status']],
  ['Có xuất hóa đơn không shop', ['invoice']],
  ['Dạ cảm ơn shop', []],
])('question: %s', (text, topics) => expect(questionsIn(text)).toEqual(topics));

test('a coating that came off and a pot thinner than expected are about quality', () => {
  expect(complaintsIn('Dùng 2 tuần đã bong lớp chống dính.')).toEqual(['quality']);
  expect(complaintsIn('Nồi mỏng hơn mình nghĩ.')).toEqual(['quality']);
  expect(complaintsIn('Chảo không bong lớp nào cả')).toEqual([]);
});

test.each(['Không có trầy xước gì', 'Nồi không trầy xước', 'Dùng lâu vẫn không bong tróc', 'Ko có bị móp', 'Shipper nhiệt tình, dễ thương', 'Mua về bị vợ chê nặng'])('praise or small talk is no complaint: %s', (text) => expect(complaintsIn(text)).toEqual([]));
test.each([
  ['Nắp kính bị vỡ', ['packaging']],
  ['Giao tới bị vỡ', ['packaging']],
  ['Bị vỡ hết rồi', ['packaging']],
  ['Shipper quăng hàng trước cổng', ['delivery']],
  ['Không dùng được, bị trầy xước hết', ['quality']],
])('still a complaint: %s', (text, topics) => expect(complaintsIn(text)).toEqual(topics));

test.each(['Shop có mà em không thấy', 'Tôi chào shop', 'Shop bán hàng gia dụng lâu chưa'])('words that only look alike without accents are no question: %s', (text) => expect(questionsIn(text)).toEqual([]));
test.each([
  ['Shop có mã nào không', ['discount']],
  ['Shop có mã không ạ', ['discount']],
  ['Tôi chảo như thế nào vậy shop', ['usage']],
  ['Chảo gang này có cần tôi chảo trước không', ['usage']],
  ['Có phải hàng giả không vậy', ['genuine']],
])('still a question: %s', (text, topics) => expect(questionsIn(text)).toEqual(topics));
