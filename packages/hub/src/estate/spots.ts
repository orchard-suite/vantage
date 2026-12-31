/**
 * The dark spots of an estate (VAN-0004): the diagrams, repositories, and
 * areas that lack a page, evidence, an owner, or a second person who
 * changed them, read from what the last measure kept. One a person already
 * answered stays out until it lacks more than it did then, and one whose insight is
 * open stands first, so a list with a limit never drops a card for a new
 * one.
 */
import type { Db } from '../db/db.ts';
import { FOR_AGENTS } from '../insights/raise.ts';
import type { Thing } from './measure.ts';

export const DARK_SPOT = 'dark-spot';

export interface DarkSpot {
  readonly thing: Thing;
  /** The space it counts in. */
  readonly workspaceId: string;
  readonly workspace: string;
  readonly scope: string | null;
  /** Its space opens only to its own people, so its insight stays there too. */
  readonly apart: boolean;
}

/** What an insight about it names, the same each time. */
export const spotSubject = (t: Pick<Thing, 'kind' | 'key'>): string => `${t.kind}:${t.key}`;

/** A count in steps that double, so only a real change is a new fact. */
const step = (n: number): number => (n ? 2 ** Math.floor(Math.log2(n)) : 0);

/** How many of a thing's parts lack a page, evidence, and a second person: a diagram's boxes, or the thing itself. */
export function lackingOf(t: Thing): { readonly page: number; readonly evidence: number; readonly one: number } {
  const parts = t.kind === 'diagram' ? t.gaps : [t];
  return { page: parts.filter((x) => x.page).length, evidence: parts.filter((x) => x.evidence).length, one: parts.filter((x) => x.one).length };
}

/** Whether nobody answers for it, and a person may say who does: an area's steward is named in the tree, and its own finder asks for one. */
export const ownerless = (t: Thing): boolean => t.kind !== 'area' && t.owner === null;

export const isDark = (t: Thing): boolean => {
  const n = lackingOf(t);
  return ownerless(t) || n.page + n.evidence + n.one > 0;
};

/** The facts that make it the finding it is. */
export function spotFacts(t: Thing): Record<string, string | number> {
  const n = lackingOf(t);
  return { 'no page': step(n.page), 'no evidence': step(n.evidence), 'one person': step(n.one), owner: ownerless(t) ? 'nobody' : 'named' };
}

/** The facts a card held when it ended, as its body lists them. */
function factsIn(body: string | null): Map<string, string> {
  const lines = (body ?? '').split(`${FOR_AGENTS}\n`)[1]?.split('\n## ')[0]?.matchAll(/^- ([^:\n]+): (.+)$/gm) ?? [];
  return new Map([...lines].map((m) => [m[1]!, m[2]!]));
}

/** Whether an answer still stands: the thing lacks nothing it did not lack then. Mending a part of it is never a new fact. */
function stands(then: ReadonlyMap<string, string>, now: Readonly<Record<string, string | number>>): boolean {
  return Object.entries(now).every(([name, v]) => (typeof v === 'number' ? v <= Number(then.get(name) ?? 0) : v === 'named' || v === then.get(name)));
}

const ORDER: Readonly<Record<Thing['kind'], number>> = { area: 0, repository: 1, diagram: 2 };

/** Each dark spot nobody has answered. */
export async function darkSpots(db: Db, orgId: string): Promise<DarkSpot[]> {
  const [rows, told] = await Promise.all([
    db.query<{ id: string; slug: string; scope: string | null; apart: boolean; things: Thing[] }>(
      "select w.id, w.slug, w.scope, w.level is not distinct from 'restricted' as apart, c.things from space_coverage c join workspaces w on w.id = c.workspace_id where c.org_id = $1 and w.disabled_at is null order by w.slug",
      [orgId],
    ),
    // What a person answered holds it back while it lacks no more than it did; what the hub ended because it was gone does not.
    db.query<{ subject: string; open: boolean; body: string | null }>(
      `select i.labels ->> 'subject' as subject, i.class in ('not-started', 'in-progress') as open,
              case when i.class not in ('not-started', 'in-progress') then b.text end as body
         from items i join item_kinds k on k.id = i.kind_id left join item_bodies b on b.id = i.body_id
        where i.org_id = $1 and k.root = 'insight' and i.labels ->> 'detector' = $2
          and not (i.class = 'parked' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state))`,
      [orgId, DARK_SPOT],
    ),
  ]);
  const open = new Set(told.filter((x) => x.open).map((x) => x.subject));
  const answered = new Map<string, Map<string, string>[]>();
  for (const x of told) if (!x.open) answered.set(x.subject, [...(answered.get(x.subject) ?? []), factsIn(x.body)]);
  const spots: DarkSpot[] = [];
  for (const r of rows) {
    for (const thing of r.things) {
      if (!isDark(thing)) continue;
      const subject = spotSubject(thing);
      if (!open.has(subject) && answered.get(subject)?.some((facts) => stands(facts, spotFacts(thing)))) continue;
      spots.push({ thing, workspaceId: r.id, workspace: r.slug, scope: r.scope, apart: r.apart });
    }
  }
  const lacks = (t: Thing): number => Object.values(lackingOf(t)).reduce((a, b) => a + b, 0);
  return spots.sort((a, b) => Number(open.has(spotSubject(b.thing))) - Number(open.has(spotSubject(a.thing))) || ORDER[a.thing.kind] - ORDER[b.thing.kind] || lacks(b.thing) - lacks(a.thing) || a.thing.key.localeCompare(b.thing.key));
}

/** The dark spot an insight's subject names, as last measured. */
export async function spotNamed(db: Db, orgId: string, subject: string): Promise<DarkSpot | undefined> {
  const cut = subject.indexOf(':');
  const [r] = await db.query<{ id: string; slug: string; scope: string | null; apart: boolean; thing: Thing }>(
    "select w.id, w.slug, w.scope, w.level is not distinct from 'restricted' as apart, t.thing from space_coverage c join workspaces w on w.id = c.workspace_id cross join lateral jsonb_array_elements(c.things) as t(thing) where c.org_id = $1 and w.disabled_at is null and t.thing ->> 'kind' = $2 and t.thing ->> 'key' = $3 limit 1",
    [orgId, subject.slice(0, cut), subject.slice(cut + 1)],
  );
  return r && { thing: r.thing, workspaceId: r.id, workspace: r.slug, scope: r.scope, apart: r.apart };
}
