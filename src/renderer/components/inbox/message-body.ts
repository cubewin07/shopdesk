import type { MessageKind } from '../../../connectors/types';
import { vi } from '../../i18n/vi';

/** What to show for a message: its text, or for photos, stickers and cards a Vietnamese label (with the card's title). */
export function messageBody(kind: MessageKind | null | undefined, text: string | null): string {
  if (!kind || kind === 'text') return text ?? '';
  // The platforms' own message types: readable text needs no name in front of it.
  if (kind === 'other' && text) return text;
  const label = vi.inbox.messageKind[kind];
  return text ? `${label}: ${text}` : label;
}
