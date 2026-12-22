import { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  testId?: string;
}

/** Accessible toggle switch labelled by `label` with optional helper description. */
export function Switch({ checked, onChange, label, description, disabled = false, testId }: SwitchProps) {
  const labelId = useId();
  const descId = useId();

  function toggle() {
    if (!disabled) onChange(!checked);
  }

  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={description ? descId : undefined}
        disabled={disabled}
        data-testid={testId}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] disabled:cursor-not-allowed disabled:opacity-45 ${
          checked ? 'border-cobalt bg-cobalt' : 'border-control bg-line-soft'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-raise transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
            checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
      <div
        className={`min-w-0 flex-1 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
        onClick={toggle}
      >
        <div id={labelId} className="text-[14.5px] font-semibold leading-snug text-ink break-words">
          {label}
        </div>
        {description && (
          <p id={descId} className="mt-0.5 text-[13px] leading-relaxed text-muted break-words">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
