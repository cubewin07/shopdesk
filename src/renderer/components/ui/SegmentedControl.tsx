import { useRef, type KeyboardEvent } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  testId?: string;
  /** For a filter inside a page, so it isn't taken for the page's own sections. */
  quiet?: boolean;
}

/** Accessible radio-group segmented control with arrow-key navigation and active option hint. */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  testId,
  quiet = false,
}: SegmentedControlProps<T>) {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.find((o) => o.value === value);

  function selectIndex(idx: number) {
    const option = options[idx];
    if (!option || disabled || option.disabled) return;
    onChange(option.value);
    btnRefs.current[idx]?.focus();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (disabled || options.length === 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectIndex((idx + 1) % options.length);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      selectIndex((idx - 1 + options.length) % options.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectIndex(options.length - 1);
    }
  }

  return (
    <div className="min-w-0">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        data-testid={testId}
        className="inline-flex max-w-full flex-wrap items-center gap-0.5"
      >
        {options.map((opt, idx) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              ref={(el) => {
                btnRefs.current[idx] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              // With nothing chosen the first one takes the focus, so the group can still be reached.
              tabIndex={active || (!selected && idx === 0) ? 0 : -1}
              disabled={disabled || opt.disabled}
              onClick={() => !disabled && !opt.disabled && onChange(opt.value)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`min-h-9 rounded-full px-4 py-1 text-[14px] font-semibold transition-all duration-[var(--dur-fast)] ease-[var(--ease-out)] disabled:cursor-not-allowed disabled:opacity-45 ${
                active
                  ? quiet
                    ? 'bg-cobalt-tint text-cobalt'
                    : 'bg-cobalt text-white'
                  : 'text-quiet hover:bg-cobalt-tint hover:text-cobalt'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {selected?.hint && (
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted break-words">{selected.hint}</p>
      )}
    </div>
  );
}
