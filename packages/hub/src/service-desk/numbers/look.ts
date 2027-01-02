/**
 * Who reads the numbers of a desk, and over which days (VAN-5108 points 3
 * and 4). Everyone who stands on the desk reads them, and so does a
 * Platform admin. Whose each case was is told to whoever runs the desk, and
 * a reader of the numbers alone is told whose customer it was and how it
 * went, never the ticket. One person's own numbers are theirs, and whoever
 * runs the desk reads them.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { workspaceBySlug } from '../../authz.ts';
import { calendarDay, dayOf } from '../../day.ts';
import { HttpError } from '../../http.ts';
import { overrides } from '../../roles.ts';
import { desksOf, keepsDesk, works, type MyDesk } from '../roster.ts';
import { BEFORE_MAX, DAYS } from './shape.ts';

const DAY_MS = 86_400_000;

/** A desk whose numbers someone reads. */
export interface NumbersDesk extends Pick<MyDesk, 'id' | 'slug' | 'name'> {
  /** They stand on it. */
  readonly mine: boolean;
  /** They may read a ticket of it. */
  readonly opens: boolean;
  /** They read whose each case was, and one person's own numbers. */
  readonly names: boolean;
}

const person = (p: Principal): boolean => p.token?.kind !== 'automation' && !p.module && !p.rule && !p.connector;
const from = (d: MyDesk, p: Principal): NumbersDesk => ({ id: d.id, slug: d.slug, name: d.name, mine: true, opens: works(d), names: d.standing === 'manager' || overrides(p) });

/** The desks someone reads the numbers of: the one asked for and every one they stand on. */
export async function numbersDesks(ctx: AppContext, p: Principal, slug: string | undefined): Promise<{ readonly desk: NumbersDesk; readonly all: readonly NumbersDesk[] }> {
  const all = (await desksOf(ctx.dbRead, p)).map((d) => from(d, p));
  const own = slug === undefined ? (all.find((d) => d.names) ?? all[0]) : all.find((d) => d.slug === slug);
  if (own) return { desk: own, all };
  const ws = slug !== undefined && person(p) && overrides(p) ? await workspaceBySlug(ctx.dbRead, p.orgId, slug) : undefined;
  if (!ws || !(await keepsDesk(ctx.dbRead, p.orgId, ws.id))) throw new HttpError(404, 'You do not stand on this service desk. The owner of its space says who reads its numbers.');
  return { desk: { id: ws.id, slug: ws.slug, name: ws.name, mine: false, opens: true, names: true }, all };
}

/** The days a page counts: the last thirty, or the thirty that many times before. */
export interface Days {
  readonly before: number;
  readonly from: number;
  readonly to: number;
}

export function daysAt(before: number, now: number): Days {
  const to = now - before * DAYS * DAY_MS;
  return { before, from: to - DAYS * DAY_MS, to };
}

/** The days a request asks for, by how many times thirty days back. */
export const beforeOf = (v: string | undefined): number => Math.min(BEFORE_MAX, Math.max(0, Math.trunc(Number(v)) || 0));

export const inDays = (d: Pick<Days, 'from' | 'to'>, c: { readonly at: number }): boolean => c.at >= d.from && c.at < d.to;

export const daysText = (d: Days): string => (d.before ? `${calendarDay(dayOf(d.from))} to ${calendarDay(dayOf(d.to))}` : `Last ${DAYS} days`);
