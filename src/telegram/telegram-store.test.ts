import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../core/store/db';
import { TelegramStore } from './telegram-store';

let db: Database;
let store: TelegramStore;

beforeEach(() => {
  db = openDb(':memory:');
  store = new TelegramStore(db, () => new Date('2026-12-05T10:00:00Z'));
});

test('paired chats are allow-listed until removed', () => {
  expect(store.isAllowed('42')).toBe(false);
  store.addChat('42', 'Bố');
  store.addChat('42', 'Bố Hà');
  expect(store.isAllowed('42')).toBe(true);
  expect(store.chats()).toEqual([{ chatId: '42', name: 'Bố Hà', pairedAt: '2026-12-05T10:00:00.000Z' }]);
  expect(store.removeChat('42')).toBe(true);
  expect(store.removeChat('42')).toBe(false);
  expect(store.isAllowed('42')).toBe(false);
});

test('saveCard keeps the newest message per escalation and chat', () => {
  store.saveCard('e1', '42', 7);
  store.saveCard('e1', '42', 9);
  store.saveCard('e1', '43', 3);
  expect(store.cardsFor('e1')).toEqual([
    { chatId: '42', messageId: 9 },
    { chatId: '43', messageId: 3 },
  ]);
  expect(store.cardsFor('e2')).toEqual([]);
});
