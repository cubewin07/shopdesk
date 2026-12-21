import type { Platform } from '../../core/domain';

const BADGE: Record<Platform, { letter: string; className: string }> = {
  shopee: { letter: 'S', className: 'bg-shopee' },
  tiktok: { letter: 'T', className: 'bg-tiktok ring-1 ring-rail-line ring-inset' },
  lazada: { letter: 'L', className: 'bg-lazada' },
  fake: { letter: 'TN', className: 'bg-test' },
};

const SIZE = {
  xs: 'h-4 w-4 rounded text-[9px]',
  sm: 'h-[18px] w-[18px] rounded-[5px] text-[10px]',
  md: 'h-[30px] w-[30px] rounded-lg text-[13px]',
  lg: 'h-[34px] w-[34px] rounded-[9px] text-sm',
};

/** Platform colour square with its letter. Decorative: the platform name is written next to it, or given to screen readers and in the tooltip. */
export function PlatformBadge({ platform, size = 'md' }: { platform: Platform; size?: keyof typeof SIZE }) {
  const b = BADGE[platform];
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center font-display leading-none font-bold text-white ${SIZE[size]} ${b.className}`}>
      {b.letter}
    </span>
  );
}
