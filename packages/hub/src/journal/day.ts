/**
 * A journal's address words, with nothing else, so the address parser
 * reads them without the journal's store.
 */
import { badRequest } from '../http.ts';

/** The address segment a journal lives at: `<workspace>/journal/<date>`. No document takes this slug (VAN-3083). */
export const JOURNAL = 'journal';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a text is a calendar day, YYYY-MM-DD, that exists. */
export function isDay(text: string): boolean {
  if (!DATE.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === text;
}

/** The day a text names, or a refusal that says the form. */
export function requireDay(text: string): string {
  if (!isDay(text)) throw badRequest(`${text} is not a day; a journal day is YYYY-MM-DD, such as 2026-12-01`);
  return text;
}
