/** Calendar days as badges count them (VAN-5102): a day is its name, `2026-03-02`, already told in the person's own zone. */
const at = (day: string): Date => new Date(`${day}T12:00:00Z`);

export function addDays(day: string, n: number): string {
  const d = at(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 for Monday to 6 for Sunday. */
export const weekdayOf = (day: string): number => (at(day).getUTCDay() + 6) % 7;
export const isWeekday = (day: string): boolean => weekdayOf(day) < 5;
/** The Monday a day's week begins on. */
export const mondayOf = (day: string): string => addDays(day, -weekdayOf(day));
