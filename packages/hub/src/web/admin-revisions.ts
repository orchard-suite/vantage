/**
 * Model use at /admin/revisions, as a model the app draws: the
 * organization's tokens month by month against its monthly cap, each
 * person's use in the month picked (split by model and by kind, revisions
 * from comments or diagrams drawn from words, with cached input apart), a
 * CSV of it, the default limits, and any person's own limits or block.
 * Every form calls the admin API.
 */
import type { Config } from '../config.ts';
import type { OrgLimits, PersonLimits } from '../revise/limits.ts';
import type { MonthTotal, PersonUse } from '../revise/usage.ts';
import { addMonths, monthKey, parseMonth, timeZone } from '../day.ts';
import { plural, when } from './library.ts';
import type { Pill } from './admin-view.ts';

export interface RevisionsModel {
  /** YYYY-MM. */
  readonly month: string;
  readonly people: readonly PersonUse[];
  /** The 12 months up to and including `month`, oldest first. */
  readonly months: readonly MonthTotal[];
  readonly limits: OrgLimits;
  readonly own: readonly PersonLimits[];
  /** Everyone who may be given limits of their own. */
  readonly everyone: readonly { readonly id: string; readonly name: string }[];
}

export function tokens(n: number): string {
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A YYYY-MM as a person reads it: November 2026, or Nov. */
function monthName(key: string, short = false): string {
  const [year, month] = key.split('-');
  const name = MONTHS[Number(month) - 1] ?? key;
  return short ? name.slice(0, 3) : `${name} ${year}`;
}

/** A person's row: what they used, their limits as the form starts from them, and where the form saves. */
export interface UseRow {
  readonly id: string;
  readonly name: string;
  readonly what: string;
  readonly models: readonly { readonly model: string; readonly kind: 'drawn' | 'revise'; readonly total: string }[];
  readonly pills: readonly Pill[];
  readonly url: string;
  readonly own?: { readonly daily: number | null; readonly monthly: number | null; readonly blocked: boolean };
}

export interface AdminRevisionsModel {
  readonly intro: string;
  readonly use?: {
    readonly month: string;
    readonly earlier: string;
    readonly later?: string;
    readonly csv: string;
    readonly total: string;
    /** Each month's bar against the fullest month or the cap, and the cap's height, both in percent. */
    readonly bars: readonly { readonly label: string; readonly pct: number; readonly current: boolean; readonly title: string }[];
    readonly cap?: { readonly pct: number; readonly label: string };
    readonly limits: OrgLimits;
    readonly rows: readonly UseRow[];
    readonly none: string;
    /** People without a row, who may be given limits. */
    readonly others: readonly { readonly id: string; readonly name: string }[];
  };
}

function useRow(p: PersonUse | undefined, own: PersonLimits | undefined, id: string, name: string, now: number): UseRow {
  return {
    id,
    name,
    what: p ? `${plural(p.revisions, 'revision')}, ${p.accepted} accepted, ${plural(p.generations, 'diagram')} drawn, last ${when(p.lastAt, now)}` : 'Nothing this month',
    models: p ? p.models.map((m) => ({ model: m.model, kind: m.kind === 'generate' ? 'drawn' : 'revise', total: tokens(m.total) })) : [],
    pills: [
      ...(p ? [{ text: `${tokens(p.total)} tokens` }] : []),
      ...(p?.cacheRead || p?.cacheWrite ? [{ text: `${tokens(p.cacheRead + p.cacheWrite)} cached` }] : []),
      ...(own?.blocked ? [{ text: 'Blocked', tone: 'bad' }] : own ? [{ text: 'Own limits', tone: 'info' }] : []),
    ],
    url: `/api/v1/admin/ai-limits/users/${encodeURIComponent(id)}`,
    ...(own ? { own: { daily: own.daily ?? null, monthly: own.monthly ?? null, blocked: own.blocked } } : {}),
  };
}

export function adminRevisionsModel(policy: Pick<Config, 'AI_BASE_URL'>, r: RevisionsModel | undefined, now = Date.now()): AdminRevisionsModel {
  const intro = policy.AI_BASE_URL
    ? `Authors may ask the organization's model to carry out open comments on a document, or to draw a new diagram from a description. Everyone shares one key, so the hub counts each person's tokens and holds them to the limits below. A day starts at midnight and a month on the first, in ${timeZone()}.`
    : 'Revisions from comments and diagrams drawn from words are off on this hub. The deployment turns them on with a model API and a key.';
  if (!r) return { intro };
  const month = parseMonth(r.month)!;
  const link = (d: Date): string => `/admin/revisions?month=${monthKey(d)}`;
  const next = addMonths(month, 1);
  const total = r.months.find((m) => m.month === r.month)?.tokens ?? 0;
  const l = r.limits;
  const cap = l.orgMonthly;
  const max = Math.max(1, cap ?? 0, ...r.months.map((m) => m.tokens));
  const ownBy = new Map(r.own.map((o) => [o.userId, o]));
  const shown = new Set(r.people.map((p) => p.userId));
  return {
    intro,
    use: {
      month: monthName(r.month),
      earlier: link(addMonths(month, -1)),
      ...(next.getTime() <= now ? { later: link(next) } : {}),
      csv: `/api/v1/admin/ai-usage.csv?month=${r.month}`,
      total: `${tokens(total)} tokens this month${cap !== null ? ` of the organization's ${tokens(cap)}` : ''}.`,
      bars: r.months.map((m) => ({ label: monthName(m.month, true), pct: Number(((m.tokens / max) * 100).toFixed(1)), current: m.month === r.month, title: `${monthName(m.month)}: ${tokens(m.tokens)} tokens, ${plural(m.revisions, 'revision')}, ${plural(m.generations, 'diagram')} drawn, ${plural(m.people, 'person', 'people')}` })),
      ...(cap !== null ? { cap: { pct: Number(((cap / max) * 100).toFixed(1)), label: `Monthly limit ${tokens(cap)}` } } : {}),
      limits: l,
      rows: [...r.people.map((p) => useRow(p, ownBy.get(p.userId), p.userId, p.name, now)), ...r.own.filter((o) => !shown.has(o.userId)).map((o) => useRow(undefined, o, o.userId, o.name, now))],
      none: `No model use in ${monthName(r.month)}.`,
      others: r.everyone.filter((e) => !shown.has(e.id) && !ownBy.has(e.id)),
    },
  };
}
