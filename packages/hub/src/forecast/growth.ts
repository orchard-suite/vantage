/**
 * How epics grow (VAN-3030). Work with parts seldom ends with the parts it
 * began with: more are found while it is built, and a forecast that counts
 * only the parts there now promises a day too soon. So each trial of a
 * forecast draws a past epic that was still open at this one's age, and
 * grows this one as that one grew: by the same share of its parts, over the
 * same days. An epic with no parts yet follows those that had none then. A
 * past epic that is itself still open has shown only part of its growth, so
 * the trial goes on from its age with another that was open then, until it
 * draws one that finished. Pure but for `epicsOf`, which reads when each
 * epic began and ended and when each part joined it.
 */
import type { Db } from '../db/db.ts';
import { inService } from '../in-service.ts';
import type { Owners } from '../scopes/owning.ts';
import { cycleOf, type FlowEvent } from './flow.ts';
import { CLASS_MOVES, inOrder, JOINED_AT } from './moves.ts';
import { NOT_WORK } from './not-work.ts';

/** How many past epics of one team and kind a forecast needs before it learns from them alone; with fewer it learns from the kind's, then from all its like: the hub's own, or the work copied from other trackers. */
export const GROWTH_MIN = 5;
/** How far back epics teach, by when they began, in days. */
export const GROWTH_DAYS = 365;
/** The share of a kind's work that has had parts from which the kind is one of epics, so one with no parts yet may gain some. */
const EPIC_KIND = 0.25;

const DAY = 86_400_000;

/** An epic, past or under way: when it began and ended, and when each part joined. Times are in milliseconds. */
export interface Epic {
  readonly id: string;
  readonly kind: string;
  readonly scope?: string | undefined;
  /** Whether it was copied from another tracker, where people work it at that tracker's pace. */
  readonly copied?: boolean;
  readonly began: number;
  /** When it was done; absent while it is not. */
  readonly ended?: number | undefined;
  /** When it was dropped. */
  readonly dropped?: number | undefined;
  /** When each part joined, first to last. */
  readonly joined: readonly number[];
}

/** An epic as it stood at a moment: how many days of its life had shown, whether they were all of it, and the day of its life each part joined on, smallest first and below zero for one there before it began. */
interface Life {
  readonly days: number;
  readonly whole: boolean;
  readonly joined: readonly number[];
}

/** What the epics known at a moment teach. */
export interface Growth {
  /** How many parts each had by then. */
  readonly parts: ReadonlyMap<string, number>;
  /** Lives by team and kind, by kind, and all of the hub's own work or all work copied from another tracker. */
  readonly lives: ReadonlyMap<string, readonly Life[]>;
  /** The lives still open at an age, with parts by then or with none, as they are asked for. */
  readonly open: Map<string, readonly Life[]>;
}

/** What one trial adds to an epic: how many parts, and how many days from its moment until the last of them joins. */
export interface Grown {
  readonly more: number;
  readonly days: number;
}

const teamKey = (x: { readonly scope?: string | undefined; readonly kind: string }): string => `team|${x.scope ?? ''}|${x.kind}`;
const kindKey = (x: { readonly kind: string }): string => `kind|${x.kind}`;
const allKey = (x: { readonly copied?: boolean | undefined }): string => (x.copied ? 'copied' : 'own');

/** How many of some sorted days fall at or before an age. */
function upTo(days: readonly number[], age: number): number {
  let n = 0;
  while (n < days.length && days[n]! <= age) n++;
  return n;
}

/** What had been seen of every epic by a moment, and nothing later. */
export function growthAt(epics: readonly Epic[], at: number): Growth {
  const lives = new Map<string, Life[]>();
  const parts = new Map<string, number>();
  for (const epic of epics) {
    const seen = epic.joined.filter((j) => j <= at);
    if (seen.length) parts.set(epic.id, seen.length);
    if (epic.began >= at || epic.began < at - GROWTH_DAYS * DAY) continue;
    const whole = epic.ended !== undefined && epic.ended <= at;
    const until = whole ? epic.ended! : Math.min(at, epic.dropped ?? at);
    const life: Life = { whole, days: (until - epic.began) / DAY, joined: seen.filter((j) => j <= until).map((j) => (j - epic.began) / DAY) };
    for (const key of [teamKey(epic), kindKey(epic), allKey(epic)]) (lives.get(key) ?? lives.set(key, []).get(key)!).push(life);
  }
  return { parts, lives, open: new Map() };
}

/** The lives of one list still open at an age, with parts by then or with none. */
function openAt(growth: Growth, key: string, age: number, parts: boolean): readonly Life[] {
  const at = `${key}|${age}|${parts}`;
  const hit = growth.open.get(at);
  if (hit) return hit;
  const found = (growth.lives.get(key) ?? []).filter((l) => l.days > age && (upTo(l.joined, age) > 0) === parts);
  growth.open.set(at, found);
  return found;
}

/**
 * How work of some age grows, one trial at a time: `rand` draws the past
 * epics it follows. `open` is how many open parts it has now. Undefined
 * when nothing like it teaches it anything: work with no parts learns only
 * from its own kind, since most work never has any.
 */
export function growerOf(growth: Growth, x: { readonly id: string; readonly scope?: string | undefined; readonly kind: string; readonly copied?: boolean | undefined }, age: number, open: number): ((rand: () => number) => Grown) | undefined {
  const now = Math.max(open, growth.parts.get(x.id) ?? 0);
  const keys = [teamKey(x), kindKey(x), ...(now ? [allKey(x)] : [])];
  // The narrowest list with enough epics still open at an age: an old epic often has too few of its own team's to follow.
  const poolAt = (at: number, parts: boolean): readonly Life[] => {
    const pools = keys.map((k) => openAt(growth, k, at, parts));
    return pools.find((p) => p.length >= GROWTH_MIN) ?? pools.findLast((p) => p.length > 0) ?? [];
  };
  if (!poolAt(age, now > 0).length) return undefined;
  return (rand) => {
    let [at, size, days] = [age, now, 0];
    for (;;) {
      const pool = poolAt(at, size > 0);
      if (!pool.length) break;
      const life = pool[Math.floor(rand() * pool.length)]!;
      const before = upTo(life.joined, at);
      const added = life.joined.length - before;
      if (added) {
        size += before ? (added / before) * size : added;
        days = life.joined.at(-1)! - age;
      }
      if (life.whole) break;
      at = life.days;
    }
    const more = Math.round(size - now);
    return more ? { more, days } : { more: 0, days: 0 };
  };
}

/** Every piece of work that has had parts, and all the work of a kind that often has them: when it began and ended, and when each part joined. A part copied from another tracker joined when it was opened there. */
export async function epicsOf(db: Db, orgId: string, owners: Owners): Promise<Epic[]> {
  const joined = new Map(
    (
      await db.query<{ id: string; joined: Date[] }>(
        `select l.target as id, array_agg(l.at order by l.at) as joined from (
           select a.target, c.id, min(${JOINED_AT('c')}) as at
             from items c join item_links a on a.item_id = c.id and a.rel = 'part-of' join item_events e on e.item_id = c.id and e.type = 'linked' and e.data ->> 'rel' = 'part-of' and e.data ->> 'target' = a.target
            where c.org_id = $1 and c.class <> 'parked' group by 1, 2) l group by 1`,
        [orgId],
      )
    ).map((r) => [r.id, r.joined.map((j) => new Date(j).getTime())]),
  );
  // Ids as a list, hashed once, in place of a join the planner would walk once for each item.
  const parents = [...joined.keys()];
  const kinds = await db.query<{ id: string }>('select kind_id as id from items where org_id = $1 and began is not null group by 1 having count(*) filter (where id in (select unnest($2::text[]))) >= count(*) * $3::real', [orgId, parents, EPIC_KIND]);
  const rows = await db.query<{ id: string; address: string; scope: string | null; workspace_id: string; owner_kind: string | null; owner_id: string | null }>(
    `select i.id, k.address, i.scope, i.workspace_id, i.owner_kind, i.owner_id from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.began is not null and (i.id = any($2::text[]) or i.kind_id = any($3::text[])) and coalesce(k.root, '') <> all($4::text[]) and coalesce(k.root, '') <> 'milestone' and ${inService('i.workspace_id')}`,
    [orgId, parents, kinds.map((k) => k.id), [...NOT_WORK]],
  );
  const moves = new Map<string, { at: Date; class: FlowEvent['class']; copied: boolean }[]>();
  for (const m of await db.query<{ id: string; at: Date; class: FlowEvent['class']; copied: boolean }>(`select i.id, m.at, m.class, m.copied from items i cross join lateral ${CLASS_MOVES('i')} m where i.id = any($1::text[]) order by i.id, m.position`, [rows.map((r) => r.id)])) (moves.get(m.id) ?? moves.set(m.id, []).get(m.id)!).push(m);
  return rows.flatMap((r) => {
    const mine = inOrder(moves.get(r.id) ?? []);
    const began = mine.find((m) => m.class === 'in-progress')?.at;
    if (!began) return [];
    const scope = owners.of({ scope: r.scope, workspaceId: r.workspace_id, team: r.owner_kind === 'team' ? r.owner_id : null })?.id;
    const end = cycleOf(mine.map((m) => ({ at: m.at.toISOString(), type: 'moved', ...(m.class ? { class: m.class } : {}) })))?.end;
    const last = mine.at(-1)!;
    return [{ id: r.id, kind: r.address, scope, ...(mine.some((m) => m.copied) ? { copied: true } : {}), began: began.getTime(), ...(end ? { ended: Date.parse(end) } : {}), ...(last.class === 'parked' ? { dropped: last.at.getTime() } : {}), joined: joined.get(r.id) ?? [] }];
  });
}
