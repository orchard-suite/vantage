/**
 * A space's numbers at a glance, beside its next moves (VAN-5059 point
 * 12), chosen by what the space is. One that keeps work counts its last
 * two weeks. One whose work runs in another tracker counts that work as
 * it stands, and draws it by step. One that keeps no work of its own
 * counts what the areas under it finished, and its goals.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { AGING_DAYS } from '../program/facts.ts';
import { plural } from './library-model.ts';

/** One number and its words; a tone marks one that waits on someone. */
export interface Figure {
  readonly n: string;
  readonly word: string;
  readonly tone?: 'risk' | 'off';
}

/** Open work in one state, and how much of it has not moved in two weeks. */
export interface StepRow {
  readonly state: string;
  readonly n: number;
  readonly stalled: number;
}

export interface SpacePulse {
  readonly title: string;
  readonly figures: readonly Figure[];
  readonly note?: string;
  readonly more: { readonly href: string; readonly text: string };
  /** A tracker's work by step, in the order it moves, for a space whose work runs there. */
  readonly steps?: { readonly title: string; readonly rows: readonly StepRow[]; readonly note: string };
}

/** Open work in other spaces, by space and state, with how much has not moved and how much has no owner. */
export interface MirrorCounts {
  readonly rows: readonly (StepRow & { readonly slug: string; readonly started: boolean; readonly nobody: number })[];
}

/** One read of the open work in the spaces that copy this one's tracker: by space and state, as the reader may see it. */
export async function mirrorCounts(ctx: AppContext, p: Principal, slugs: readonly string[]): Promise<MirrorCounts> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ slug: string; state: string; cls: string; n: number; stalled: number; nobody: number }>(
    `select w.slug, i.state, i.class as cls, count(*)::int as n, count(*) filter (where least(i.state_since, i.active_at) < now() - make_interval(days => ${AGING_DAYS}))::int as stalled, count(*) filter (where i.owner_id is null)::int as nobody from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and w.slug = any($2::text[]) and i.class in ('not-started', 'in-progress') and ${vis.sql} group by w.slug, i.state, i.class order by i.class desc, count(*) desc, i.state`,
    [p.orgId, slugs, ...vis.params],
  );
  return { rows: rows.map((r) => ({ slug: r.slug, state: r.state, n: Number(r.n), stalled: Number(r.stalled), nobody: Number(r.nobody), started: r.cls === 'in-progress' })) };
}

export interface PulseIn {
  readonly href: string;
  readonly year: number;
  readonly holdsWork: boolean;
  /** The tracker its work runs in, the spaces that copy it, and their open work, when its work runs there. */
  readonly tracker?: { readonly name: string; readonly copies: readonly { readonly slug: string; readonly name: string }[]; readonly counts: MirrorCounts };
  readonly shipped: number;
  readonly lead?: number;
  readonly building: number;
  readonly epics: number;
  readonly agents: number;
  readonly filed: number;
  readonly decided: number;
  readonly closed: number;
  readonly acted: number;
  readonly ruling: number;
  readonly goals?: { readonly behind: number; readonly total: number; readonly daysLeft: number };
}

/** The line under a tracker's steps: each step in order, and what the color says. */
const stepsNote = (rows: readonly StepRow[]): string => `${rows.map((r, i) => (i ? r.state : r.state.charAt(0).toUpperCase() + r.state.slice(1))).join(', ')}. Amber: no move in ${plural(AGING_DAYS, 'day')}.`;

const sum = (rows: MirrorCounts['rows'], f: (r: MirrorCounts['rows'][number]) => number): number => rows.reduce((s, r) => s + f(r), 0);

/** The numbers for the space as it is: keeping work, copying a tracker's, or keeping none. */
export function spacePulse(m: PulseIn): SpacePulse {
  const analytics = { href: `${m.href}?tab=analytics`, text: 'Analytics' };
  if (m.tracker) {
    const t = m.tracker;
    const r = t.counts.rows;
    const started = r.filter((x) => x.started);
    const stalled = sum(started, (x) => x.stalled);
    // The copy with the most work started is drawn by step: each tracker project moves through steps of its own.
    const most = t.copies.map((c) => ({ c, n: sum(started.filter((x) => x.slug === c.slug), (x) => x.n), open: sum(r.filter((x) => x.slug === c.slug), (x) => x.n) })).sort((a, b) => b.n - a.n || b.open - a.open)[0];
    const steps = most ? r.filter((x) => x.slug === most.c.slug) : [];
    const own = most ? most.c.name.replace(` (${t.name})`, '') : '';
    return {
      title: `Work in ${t.name}`,
      more: most ? { href: `/w/${encodeURIComponent(most.c.slug)}/work`, text: 'Work' } : analytics,
      figures: [
        { n: String(sum(started, (x) => x.n)), word: 'started' },
        { n: String(stalled), word: `no move in ${AGING_DAYS} days`, ...(stalled ? { tone: 'risk' as const } : {}) },
        { n: String(sum(r.filter((x) => !x.started), (x) => x.n)), word: 'waiting to start' },
        { n: String(sum(r, (x) => x.nobody)), word: 'with no owner' },
      ],
      ...(steps.length ? { steps: { title: `${own}, by step`, rows: steps.map(({ state, n, stalled: s }) => ({ state, n, stalled: s })), note: stepsNote(steps) } } : {}),
    };
  }
  if (m.holdsWork) {
    return {
      title: 'Two weeks',
      more: analytics,
      figures: [
        { n: String(m.shipped), word: 'shipped' },
        { n: m.lead !== undefined ? `${m.lead} d` : 'none', word: 'filed to shipped' },
        ...(m.epics ? [{ n: String(m.building), word: m.building === 1 ? 'epic building' : 'epics building' }] : []),
        { n: String(m.agents), word: m.agents === 1 ? 'agent at work' : 'agents at work' },
        { n: String(m.filed), word: 'filed this week' },
        { n: String(m.decided), word: 'decided this week' },
      ],
    };
  }
  const g = m.goals;
  return {
    title: 'Two weeks',
    more: analytics,
    note: 'Work tracked in Vantage, across the areas under it.',
    figures: [
      { n: String(m.shipped), word: 'work items finished' },
      { n: String(m.closed), word: 'roadmap items closed' },
      { n: String(m.acted), word: 'insights acted on' },
      { n: String(m.ruling), word: m.ruling === 1 ? 'decision waits on you' : 'decisions wait on you' },
      ...(g ? [{ n: `${g.behind} / ${g.total}`, word: 'goals behind', ...(g.behind ? { tone: 'risk' as const } : {}) }, { n: String(g.daysLeft), word: `${g.daysLeft === 1 ? 'day' : 'days'} left in ${m.year}` }] : []),
    ],
  };
}
