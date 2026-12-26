interface Props {
  title: string;
  hint?: string;
  testId?: string;
  /** Drop the card frame when the empty state sits inside an existing card. */
  bare?: boolean;
}

/** The one empty-state look every page uses: a calm title and a single hint line. */
export function EmptyState({ title, hint, testId, bare = false }: Props) {
  return (
    <div data-testid={testId} className={`flex flex-col items-start gap-1.5 px-6 py-8 ${bare ? '' : 'card'}`}>
      <p className="font-display text-xl font-semibold text-cobalt">{title}</p>
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}
