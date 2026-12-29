const MINUTE = 60_000;

/** How long a buyer waited: "dưới 1 phút", "6 phút", "1 giờ 20 phút", "2 ngày". */
export function formatWait(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 1) return 'dưới 1 phút';
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)} ngày`;
  return minutes % 60 ? `${hours} giờ ${minutes % 60} phút` : `${hours} giờ`;
}
