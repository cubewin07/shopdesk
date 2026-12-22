import { vi } from '../i18n/vi';

/** First run: no shops yet. The three steps are the real order of work, so they are numbered. */
export function WelcomeView({ onAddShop }: { onAddShop: () => void }) {
  const t = vi.welcome;
  return (
    <div data-testid="welcome" className="flex min-h-full items-center px-10 py-12">
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-9">
        <div className="flex flex-col gap-3">
          <h1 className="max-w-[18ch] font-display text-[40px] leading-[1.12] font-bold tracking-tight text-balance text-cobalt">{t.title}</h1>
          <p className="max-w-[58ch] text-[16.5px] leading-relaxed text-quiet">{t.intro}</p>
        </div>
        <ol className="flex flex-col">
          {t.steps.map((step, i) => (
            <li key={step.title} className="flex gap-5 border-t border-line py-4 last:border-b">
              <span aria-hidden="true" className="w-6 shrink-0 font-display text-2xl leading-none font-bold text-cobalt tabular-nums">
                {i + 1}
              </span>
              <div className="flex flex-col gap-0.5">
                <h2 className="font-semibold">{step.title}</h2>
                <p className="text-[14.5px] leading-relaxed text-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" data-testid="welcome-add-shop" onClick={onAddShop} className="btn-primary min-h-12 self-start px-6 text-base">
          {t.addShop}
        </button>
      </div>
    </div>
  );
}
