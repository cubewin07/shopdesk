import type { Platform } from '../../core/domain';

const BADGE: Record<Platform, { letter: string; className: string }> = {
  shopee: { letter: 'S', className: 'border-shopee text-shopee' },
  tiktok: { letter: 'T', className: 'border-tiktok text-tiktok' },
  lazada: { letter: 'L', className: 'border-lazada text-lazada' },
  fake: { letter: 'TN', className: 'border-test text-test' },
};

const SIZE = {
  xs: 'h-[18px] w-[18px] border-[1.5px] text-[9px]',
  sm: 'h-[22px] w-[22px] border-2 text-[10px]',
  md: 'h-8 w-8 border-[3px] text-[13px]',
  lg: 'h-9 w-9 border-[3px] text-sm',
};

/** A shop's dish: white enamel with the platform's colour as its rim. Decorative: the platform name is written next to it, or given to screen readers and in the tooltip. */
export function PlatformBadge({ platform, size = 'md' }: { platform: Platform; size?: keyof typeof SIZE }) {
  const b = BADGE[platform];
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-white pt-px font-display leading-none font-bold ${SIZE[size]} ${b.className}`}>
      {b.letter}
    </span>
  );
}
