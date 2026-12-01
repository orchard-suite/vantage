/**
 * A list over dates takes a range of days, and an answer that leaves some
 * out names the call for its next page (VAN-5016). The days are the
 * estate's; each end is kept.
 */
import { z } from 'zod';
import { instantOf } from '../day.ts';
import { badRequest } from '../http.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The arguments every list over dates takes. */
export const DATED = {
  from: z.string().optional().describe("The first day to list, YYYY-MM-DD, in the estate's time zone"),
  to: z.string().optional().describe('The last day to list, YYYY-MM-DD'),
  skip: z.number().int().min(0).optional().describe('Skip this many; an answer that leaves some out names the next'),
};

export interface Dated {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly skip?: number | undefined;
}

/** The instants a range of days covers: from the start of `from` to the start of the day after `to`. */
export interface Window {
  readonly after: Date | null;
  readonly before: Date | null;
}

function dayStart(day: string, field: string): number {
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw badRequest(`${field} is a day, YYYY-MM-DD`);
  return Date.parse(`${day}T00:00:00Z`);
}

export function windowOf(d: Dated): Window {
  return { after: d.from ? instantOf(dayStart(d.from, 'from')) : null, before: d.to ? instantOf(dayStart(d.to, 'to') + 86_400_000) : null };
}

/** Whether an instant falls in a window. */
export const inWindow = (w: Window, at: Date): boolean => (!w.after || at >= w.after) && (!w.before || at < w.before);

/** The line that names the next page of a list that left some out. */
export function nextPage(tool: string, args: Record<string, unknown>, d: Dated, shown: number): string {
  const next = { ...args, ...(d.from ? { from: d.from } : {}), ...(d.to ? { to: d.to } : {}), skip: (d.skip ?? 0) + shown };
  return `more: ${tool} ${JSON.stringify(next)}`;
}
