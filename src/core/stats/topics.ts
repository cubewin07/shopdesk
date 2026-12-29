import { parse } from 'yaml';
import { z } from 'zod';
import closingsRaw from '../../../config/topics/closings.vi.yaml?raw';
import complaintsRaw from '../../../config/topics/complaints.vi.yaml?raw';
import questionsRaw from '../../../config/topics/questions.vi.yaml?raw';
import { normalizeVi } from '../policy/normalize';
import { anyWord } from '../policy/word-match';
import { COMPLAINT_TOPICS, QUESTION_TOPICS, type ComplaintTopic, type QuestionTopic } from './topic-names';

/** What a text is about, by plain word lists in config/topics. No model reads it, and nothing in it is acted on. */
const listOf = <T extends string>(raw: string, topics: readonly T[]): Record<T, string[]> =>
  z.strictObject(Object.fromEntries(topics.map((t) => [t, z.array(z.string().trim().min(2)).min(1)]))).parse(parse(raw)) as Record<T, string[]>;

/** "không bị móp" is no complaint about "móp", and "không có trầy xước" none about either word. */
const NOT = '(?<![a-z0-9])(?:khong|ko|k|chua|chang) (?:(?:co|he|bi) ){0,2}(?:(?:tray|bong|mop) )?';

function finder<T extends string>(raw: string, topics: readonly T[], unless?: string): (text: string) => T[] {
  let patterns: [T, RegExp][] | null = null;
  return (text) => {
    if (!patterns) {
      const lists = listOf(raw, topics);
      patterns = topics.map((t) => [t, anyWord(lists[t], unless)]);
    }
    const normal = normalizeVi(text);
    return patterns.flatMap(([topic, pattern]) => (pattern.test(normal) ? [topic] : []));
  };
}

export const complaintsIn: (text: string) => ComplaintTopic[] = finder(complaintsRaw, COMPLAINT_TOPICS, NOT);
export const questionsIn: (text: string) => QuestionTopic[] = finder(questionsRaw, QUESTION_TOPICS);

const words = (text: string): string => normalizeVi(text).replace(/[^a-z0-9]+/g, ' ').trim();
let closings: Set<string> | null = null;

/** The whole message is a closing word or thanks, or nothing but emoji. With a question mark it never is. */
export function isClosing(text: string): boolean {
  if (text.includes('?')) return false;
  closings ??= new Set(z.array(z.string().trim().min(2)).min(1).parse(parse(closingsRaw)).map(words));
  const said = words(text);
  return said === '' ? /\p{Extended_Pictographic}/u.test(text) : closings.has(said);
}
