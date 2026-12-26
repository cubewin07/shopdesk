import type { ReactNode } from 'react';

interface Props {
  name: string;
  value: string;
  title: string;
  hint: string;
  hintId: string;
  selected: boolean;
  onSelect: () => void;
  icon?: ReactNode;
}

/** One choice in a group of cards; the whole card is the radio button. */
export function RadioCard({ name, value, title, hint, hintId, selected, onSelect, icon }: Props) {
  return (
    <label
      className={`relative flex cursor-pointer items-start gap-3 rounded-[18px] border-2 bg-white p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
        selected ? 'border-cobalt bg-cobalt-tint' : 'border-line hover:border-control'
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={selected}
        aria-label={title}
        aria-describedby={hintId}
        onChange={onSelect}
        className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-xl opacity-0"
      />
      {icon}
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-bold leading-snug text-ink">{title}</div>
        <div id={hintId} className="mt-0.5 text-[12px] leading-snug text-muted break-words">
          {hint}
        </div>
      </div>
    </label>
  );
}
