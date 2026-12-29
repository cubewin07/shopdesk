import type { Platform } from '../../core/domain';

// a shopping bag, a music note, a heart; drawn here, on a 24 grid
const BAG = 'M5.5 8.5h13l-1 11h-11zM8.7 8.5V8a3.3 3.3 0 0 1 6.6 0v.5';
const NOTE = 'M13.2 4.5v10.8a3.6 3.6 0 1 1-3.6-3.6M13.2 4.5c.3 2.6 2.2 4.4 4.9 4.6';
const HEART = 'M12 19.2 5.2 12.6a4.2 4.2 0 0 1 5.9-6l.9.9.9-.9a4.2 4.2 0 0 1 5.9 6z';

// a shop front under its awning
const STORE = 'M4 9.5 5.5 4.5h13L20 9.5a2.67 2.67 0 0 1-5.33 0 2.67 2.67 0 0 1-5.34 0A2.67 2.67 0 0 1 4 9.5zM5.8 12.6v6.9h12.4v-6.9';

const BADGE: Record<Platform, { colour: string; path?: string; solid?: boolean; letters?: string }> = {
  shopee: { colour: 'bg-shopee/10 text-shopee', path: BAG },
  tiktok: { colour: 'bg-tiktok/10 text-tiktok', path: NOTE },
  lazada: { colour: 'bg-lazada/10 text-lazada', path: HEART, solid: true },
  fake: { colour: 'bg-test/10 text-test', letters: 'TN' },
  store: { colour: 'bg-store/10 text-store', path: STORE },
};

const SIZE = {
  xs: 'h-[18px] w-[18px] rounded-[5px] text-[9px]',
  sm: 'h-6 w-6 rounded-[7px] text-[10px]',
  md: 'h-8 w-8 rounded-[9px] text-[13px]',
  lg: 'h-10 w-10 rounded-[12px] text-sm',
};

/** A platform's mark: a sign of its own on a breath of its colour, the same wherever a shop is named. Decorative: the platform's name is written next to it, or given to screen readers and in the tooltip. */
export function PlatformBadge({ platform, size = 'md' }: { platform: Platform; size?: keyof typeof SIZE }) {
  const b = BADGE[platform];
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center font-bold ${SIZE[size]} ${b.colour}`}>
      {b.path ? (
        <svg viewBox="0 0 24 24" fill={b.solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[68%] w-[68%]">
          <path d={b.path} />
        </svg>
      ) : (
        b.letters
      )}
    </span>
  );
}
