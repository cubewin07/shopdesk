import type { Tone } from './sales';

/** Good news is jade, bad news lacquer; anything else stays quiet. */
export const TONE_INK: Record<Tone, string> = { up: 'text-jade', down: 'text-lacquer', plain: 'text-muted' };
/** A word beside a figure: the figure is the one to read first. */
export const TONE: Record<Tone, string> = { up: 'font-normal text-jade', down: 'font-normal text-lacquer', plain: 'font-normal text-muted' };
