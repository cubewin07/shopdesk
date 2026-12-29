import { expect, test } from 'vitest';
import { authorsOf, type SentRow, type ShopMessage } from './reply-authors';

const MIN = 60_000;
const msg = (id: string, text: string, at: number, sender: ShopMessage['sender'] = 'seller_human'): ShopMessage => ({ platformMessageId: id, text, at, sender });
const row = (over: Partial<SentRow>): SentRow => ({ platformMessageId: null, text: 'Dạ còn ạ', author: 'claude', createdAt: 0, sentAt: MIN, ...over });

test('a message ShopDesk sent is found by its id, whatever the platform calls its sender', () => {
  expect(authorsOf([msg('m1', 'Dạ còn ạ', MIN)], [row({ platformMessageId: 'm1' })])).toEqual(['claude']);
  expect(authorsOf([msg('m1', 'Dạ còn ạ', MIN)], [row({ platformMessageId: 'm1', author: 'people' })])).toEqual(['people']);
});

test('without a real id it is found by its text, spacing aside', () => {
  expect(authorsOf([msg('real', 'Dạ  còn ạ\n', MIN)], [row({ platformMessageId: 'sm-send:1' })])).toEqual(['claude']);
});

test('accents written as separate characters are the same text', () => {
  expect(authorsOf([msg('real', 'Dạ còn ạ'.normalize('NFD'), MIN)], [row({ text: 'Dạ còn ạ'.normalize('NFC') })])).toEqual(['claude']);
});

test('one sent row explains one message: the same words typed again are a person', () => {
  expect(authorsOf([msg('a', 'Dạ còn ạ', MIN), msg('b', 'Dạ còn ạ', 1.5 * MIN)], [row({})])).toEqual(['claude', 'people']);
});

test('a row already found by its id is not used for another message', () => {
  expect(authorsOf([msg('a', 'Dạ còn ạ', MIN / 2), msg('m1', 'Dạ còn ạ', MIN)], [row({ platformMessageId: 'm1' })])).toEqual(['people', 'claude']);
});

test('the same words at another time are not ours; a send without an answer from the platform may arrive later', () => {
  expect(authorsOf([msg('a', 'Dạ còn ạ', 60 * MIN)], [row({})])).toEqual(['people']);
  expect(authorsOf([msg('a', 'Dạ còn ạ', 60 * MIN)], [row({ sentAt: null })])).toEqual(['claude']);
  expect(authorsOf([msg('a', 'Dạ còn ạ', 60 * MIN)], [row({ createdAt: 100 * MIN, sentAt: null })])).toEqual(['people']);
});

test('no match: a person typed it on the platform, unless it is already known as Claude’s', () => {
  expect(authorsOf([msg('a', 'Có em nhé', 0), msg('b', 'Dạ', 0, 'seller_ai')], [])).toEqual(['people', 'claude']);
});
