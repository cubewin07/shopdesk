import { useId, type InputHTMLAttributes, type Ref } from 'react';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  label: string;
  /** The label is written beside the field already. */
  hideLabel?: boolean;
  value: string;
  onValue: (text: string) => void;
  error: string | null;
  inputRef?: Ref<HTMLInputElement>;
}

/** A field for an amount of money, with what is wrong with it in words below. */
export function AmountField({ label, hideLabel = false, value, onValue, error, inputRef, className = '', ...rest }: Props) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'label-sm'}>
        {label}
      </label>
      <span className="relative flex">
        <input
          {...rest}
          ref={inputRef}
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onValue(e.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`field w-full pr-8 text-right font-semibold tabular-nums ${error ? 'border-lacquer' : ''} ${className}`}
        />
        <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted">
          ₫
        </span>
      </span>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] leading-snug font-semibold text-lacquer">
          {error}
        </p>
      )}
    </div>
  );
}
