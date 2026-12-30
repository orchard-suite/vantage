/**
 * Days, clock times, and schedules as people say them. It imports nothing, so
 * whatever words a schedule (a job, a rule) can read it.
 */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const listed = (all: readonly string[]): string => (all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}`);

/** A clock time as people say it: 3 PM, 7:30 AM. */
const clock = (h: number, min: number): string => `${h % 12 || 12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
export const clockOf = (hhmm: string): string => {
  const [h, min] = hhmm.split(':').map(Number);
  return clock(h ?? 0, min ?? 0);
};

/** Which days a cron names, in words; undefined for one words do not hold. */
function daysOf(field: string): string | undefined {
  if (field === '*') return 'Each day';
  if (field === '1-5') return 'Monday to Friday';
  const days = field.split(',').map(Number);
  return days.every((d) => Number.isInteger(d) && d >= 0 && d <= 7) ? listed(days.map((d) => DAYS[d % 7]!)) : undefined;
}

/** A five-field cron in words: Friday, 3 PM. */
export function cronWhen(cron: string): string {
  if (/^\d{1,2} \* \* \* \*$/.test(cron.trim())) return 'Each hour';
  const m = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\S+)$/.exec(cron.trim());
  const day = m && (m[3] === '*' ? daysOf(m[4]!) : m[4] === '*' ? `Day ${m[3]} of each month` : undefined);
  return m && day ? `${day}, ${clock(Number(m[2]), Number(m[1]))}` : 'On a schedule';
}
