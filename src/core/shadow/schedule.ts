/** Vietnam has no daylight saving: always UTC+7. */
const VN_OFFSET_MS = 7 * 3_600_000;
const DIGEST_MINUTE_OF_DAY = 21 * 60 + 30;

/** The next shadow-week digest time: 21:30 in Vietnam, strictly after `now`. */
export function nextDigestAt(now: Date): Date {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const todayAt = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) + DIGEST_MINUTE_OF_DAY * 60_000 - VN_OFFSET_MS;
  return new Date(todayAt > now.getTime() ? todayAt : todayAt + 86_400_000);
}
