import type { ReactNode } from 'react';
import { vi } from '../../i18n/vi';
import { SHOP_INFO_END, SHOP_INFO_START } from './shop-info';

type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'paragraph'; text: string };

function renderInlineBold(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) parts.push(text.slice(lastIdx, match.index));
    parts.push(
      <strong key={key++} className="font-semibold text-ink">
        {match[1]}
      </strong>,
    );
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) parts.push(text.slice(lastIdx));
  return parts.length > 0 ? parts : [text];
}

function parseMarkdown(raw: string): Block[] {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replaceAll(SHOP_INFO_START, '')
    .replaceAll(SHOP_INFO_END, '');
  const lines = cleaned.split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === '') {
      i++;
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]!.length as 1 | 2 | 3, text: heading[2]!.trim() });
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!;
        const item = /^[-*]\s+(.*)$/.exec(cur);
        if (item) {
          items.push(item[1]!.trim());
          i++;
        } else if (items.length > 0 && cur.startsWith('  ') && cur.trim() !== '') {
          items[items.length - 1] = `${items[items.length - 1]}\n${cur.trim()}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i]!;
        const item = /^\d+\.\s+(.*)$/.exec(cur);
        if (item) {
          items.push(item[1]!.trim());
          i++;
        } else if (items.length > 0 && cur.startsWith('  ') && cur.trim() !== '') {
          items[items.length - 1] = `${items[items.length - 1]}\n${cur.trim()}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i]!;
      if (cur.trim() === '' || /^(#{1,3})\s+/.test(cur) || /^[-*]\s+/.test(cur) || /^\d+\.\s+/.test(cur)) {
        break;
      }
      paraLines.push(cur.trim());
      i++;
    }
    if (paraLines.length > 0) blocks.push({ kind: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

/** Lightweight safe Markdown preview supporting headings, bullet/numbered lists, bold, and paragraphs. */
export function MarkdownPreview({ content }: { content: string }) {
  const blocks = parseMarkdown(content);

  return (
    <div
      data-testid="handbook-preview"
      className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-[18px] border-2 border-line bg-white p-6 text-[15px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]"
    >
      {blocks.length === 0 ? (
        <p className="text-muted">{vi.handbooks.previewEmpty}</p>
      ) : (
        <div className="space-y-4">
          {blocks.map((block, idx) => {
            if (block.kind === 'heading') {
              if (block.level === 1) {
                return (
                  <h1 key={idx} className="font-display text-2xl font-bold tracking-tight text-ink">
                    {renderInlineBold(block.text)}
                  </h1>
                );
              }
              if (block.level === 2) {
                return (
                  <h2 key={idx} className="border-b border-line-soft pb-1.5 font-display text-lg font-bold tracking-tight text-ink">
                    {renderInlineBold(block.text)}
                  </h2>
                );
              }
              return (
                <h3 key={idx} className="font-display text-base font-bold text-ink">
                  {renderInlineBold(block.text)}
                </h3>
              );
            }
            if (block.kind === 'ul') {
              return (
                <ul key={idx} className="list-disc space-y-1.5 pl-5">
                  {block.items.map((item, itemIdx) => (
                    <li key={itemIdx} className="whitespace-pre-wrap">
                      {renderInlineBold(item)}
                    </li>
                  ))}
                </ul>
              );
            }
            if (block.kind === 'ol') {
              return (
                <ol key={idx} className="list-decimal space-y-1.5 pl-5">
                  {block.items.map((item, itemIdx) => (
                    <li key={itemIdx} className="whitespace-pre-wrap">
                      {renderInlineBold(item)}
                    </li>
                  ))}
                </ol>
              );
            }
            return (
              <p key={idx} className="whitespace-pre-wrap">
                {renderInlineBold(block.text)}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}
