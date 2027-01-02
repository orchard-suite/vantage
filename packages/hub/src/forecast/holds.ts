/**
 * How often forecasts hold (VAN-3055). Each forecast the hub played again
 * (replay.ts) is judged the day after its 85 percent line: held when the
 * work was done by that day, missed when it was not, and left out when it
 * was dropped first. The count is over a scope and a kind, with
 * work that had parts when it was forecast apart from single pieces, since
 * the two rest on different ground and miss at different rates. It holds the lines that fell in
 * the window, and it goes with every forecast there. A miss
 * keeps why where the events show it: work added after the forecast, or a
 * wait that ended later than its own forecast said. Counted from the
 * events each time, never stored as truth.
 */
import type { Db } from '../db/db.ts';
import type { StateClass } from '@vantage/model';
import { dayOf, dayStartOf } from '../day.ts';
import { addDays } from '../tracking/due.ts';
import { inService } from '../in-service.ts';
import { placeSql } from '../tracking/item-facts.ts';
import type { Forecast } from './simulate.ts';
import { CLASS_MOVES, inOrder, JOINED_AT } from './moves.ts';

/** How far back lines are judged, in days. */
export const HOLD_DAYS = 90;
/** How many judged lines a rate needs before it says anything. */
export const HOLD_MIN = 5;
/** Below this share a line holds too rarely: it should hold 85 times in 100, and a few misses are chance. */
export const HOLD_RARE = 0.7;

/** How often the 85 percent line held for one scope and kind, for its work with parts or its single pieces. */
export interface Hold {
  /** How many lines were judged. */
  readonly n: number;
  readonly held: number;
  /** Of the misses, how many had work added after the forecast that was not done by the line. */
  readonly added: number;
  /** Of the misses, how many waited on work that ended later than its own forecast said. */
  readonly late: number;
}

const OPEN: readonly StateClass[] = ['not-started', 'in-progress'];
/** Whether the item (aliased `i`) is work with parts, which is held against other work with parts. */
export const HAS_PARTS = "exists (select 1 from items c where c.parent_id = i.id and c.class <> 'parked')";
interface Place {
  readonly scope: string | null;
  readonly kind: string;
  readonly parts: boolean;
}
const placeOf = (p: Place): string => `${p.scope ?? ''}|${p.kind}|${p.parts}`;

/** Every judged forecast of the organization, counted by scope, kind, and whether it has parts. */
export async function holdsBy(db: Db, orgId: string, now = new Date()): Promise<Map<string, Hold>> {
  const today = dayOf(now);
  const rows = await db.query<{ id: string; made_at: Date; p85: string; waits: Record<string, string> } & Place>(
    `select i.id, r.made_at, r.p85, r.waits, ${placeSql()} as scope, i.kind_id as kind, r.parts
       from forecast_replays r join items i on i.id = r.item_id
      where r.org_id = $1 and r.p85 < $2 and r.p85 >= $3 and ${inService('i.workspace_id')}`,
    [orgId, today, addDays(today, -HOLD_DAYS)],
  );
  if (!rows.length) return new Map();
  const classes = await classesOf(db, rows.map((r) => r.id));
  const judged = rows.map((r) => ({ ...r, stood: classes(r.id, r.p85) })).filter((r) => r.stood !== 'parked');
  const missed = judged.filter((r) => r.stood !== 'done');
  const why = await reasons(db, missed);
  const out = new Map<string, { n: number; held: number; added: number; late: number }>();
  for (const r of judged) {
    const key = placeOf(r);
    const h = out.get(key) ?? out.set(key, { n: 0, held: 0, added: 0, late: 0 }).get(key)!;
    h.n += 1;
    if (r.stood === 'done') h.held += 1;
    if (why.added.has(r.id)) h.added += 1;
    if (why.late.has(r.id)) h.late += 1;
  }
  return out;
}

type ClassOn = (id: string, day: string) => StateClass | undefined;

/** What class each item stood in at the end of a day, read from its moves; none before it was made. */
async function classesOf(db: Db, ids: readonly string[]): Promise<ClassOn> {
  const moves = new Map<string, { at: number; class: StateClass }[]>();
  if (ids.length) {
    const rows = await db.query<{ id: string; class: StateClass; at: Date; copied: boolean }>(
      `select i.id, m.class, m.at, m.copied from items i cross join lateral ${CLASS_MOVES('i')} m where i.id = any($1::text[]) order by i.id, m.position`,
      [[...new Set(ids)]],
    );
    const by = new Map<string, typeof rows>();
    for (const r of rows) (by.get(r.id) ?? by.set(r.id, []).get(r.id)!).push(r);
    for (const [id, mine] of by) moves.set(id, inOrder(mine).map((r) => ({ at: r.at.getTime(), class: r.class })));
  }
  const ends = new Map<string, number>();
  const endOf = (day: string): number => ends.get(day) ?? ends.set(day, dayStartOf(addDays(day, 1)).getTime()).get(day)!;
  return (id, day) => moves.get(id)?.findLast((m) => m.at < endOf(day))?.class;
}

interface Missed {
  readonly id: string;
  readonly made_at: Date;
  readonly p85: string;
  readonly waits: Readonly<Record<string, string>>;
}

/** Why each missed line was missed, where the events show it. */
async function reasons(db: Db, missed: readonly Missed[]): Promise<{ added: Set<string>; late: Set<string> }> {
  const added = new Set<string>();
  const late = new Set<string>();
  if (!missed.length) return { added, late };
  const ids = missed.map((m) => m.id);
  // The work under each, or toward it, and when it joined.
  const under = await db.query<{ id: string; of: string; at: Date }>(
    `select l.item_id as id, l.target as of, max(case when l.rel = 'part-of' then ${JOINED_AT('c')} else e.at end) as at from item_links l join items c on c.id = l.item_id
       join item_events e on e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = l.rel and e.data ->> 'target' = l.target
      where l.rel in ('part-of', 'toward') and l.target = any($1::text[]) group by 1, 2`,
    [ids],
  );
  // The waits each of them, and each piece of work under them, took on.
  const waits = await db.query<{ id: string; target: string; at: Date }>(
    `select e.item_id as id, e.data ->> 'target' as target, e.at from item_events e join items w on w.id = e.data ->> 'target'
      where e.item_id = any($1::text[]) and e.type = 'linked' and e.data ->> 'rel' = 'waits-on'`,
    [[...new Set([...ids, ...under.map((u) => u.id)])]],
  );
  const classes = await classesOf(db, [...under.map((u) => u.id), ...waits.map((w) => w.target), ...missed.flatMap((m) => Object.keys(m.waits))]);
  const openOn: (...at: Parameters<ClassOn>) => boolean = (id, day) => OPEN.includes(classes(id, day)!);
  for (const m of missed) {
    const made = new Date(m.made_at).getTime();
    const mine = under.filter((u) => u.of === m.id);
    const near = new Set([m.id, ...mine.map((u) => u.id)]);
    const joined = [...mine, ...waits.filter((w) => near.has(w.id)).map((w) => ({ id: w.target, at: w.at }))].filter((x) => new Date(x.at).getTime() > made);
    if (joined.some((x) => openOn(x.id, m.p85))) added.add(m.id);
    if (Object.entries(m.waits).some(([id, day]) => openOn(id, day))) late.add(m.id);
  }
  return { added, late };
}

/** A forecast with how often its lines held, beside each item and milestone it holds. */
export async function withHolds(db: Db, orgId: string, fc: Forecast, now = new Date()): Promise<Forecast> {
  const by = await holdsBy(db, orgId, now);
  if (!by.size) return fc;
  const keys = [...by.keys()];
  const ids = [...Object.keys(fc.items), ...Object.keys(fc.milestones)];
  const at = new Map((await db.query<{ id: string } & Omit<Place, 'parts'>>(`select i.id, ${placeSql()} as scope, i.kind_id as kind from items i where i.id = any($1::text[])`, [ids])).map((r) => [r.id, keys.indexOf(placeOf({ ...r, parts: fc.items[r.id]?.basis.group === 'parts' }))]));
  const like = <T>(of: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(Object.entries(of).map(([id, f]) => [id, (at.get(id) ?? -1) >= 0 ? { ...f, like: at.get(id)! } : f]));
  return { ...fc, items: like(fc.items), milestones: like(fc.milestones), holds: [...by.values()] };
}

/** How often lines like this forecast's held; none when no such line has come due. */
export const holdOf = (fc: Pick<Forecast, 'holds'>, f: { readonly like?: number | undefined } | undefined): Hold | undefined => (f?.like === undefined ? undefined : fc.holds?.[f.like]);

const rare = (h: Hold): boolean => h.n >= HOLD_MIN && h.held / h.n < HOLD_RARE;

/** The rate in a few words, for a line that has little room; none while too few came due to say. */
export const holdShort = (h: Hold | undefined): string | undefined => (h && h.n >= HOLD_MIN ? `such forecasts held ${h.held} of ${h.n} times${rare(h) ? ', too rarely' : ''}` : undefined);

/** Why lines missed, in words, where the events show it. */
function whyText(h: Hold): string {
  const missed = h.n - h.held;
  const parts = [...(h.added ? [`${h.added} had work added after the forecast`] : []), ...(h.late ? [`${h.late} waited on work that came late`] : [])];
  return parts.length ? `Of the ${missed} that missed, ${parts.join(', and ')}.` : `The history does not show why the ${missed} missed.`;
}

/** The rate as sentences a person reads beside a forecast. */
export function holdText(h: Hold | undefined): string {
  if (!h || h.n < HOLD_MIN) return `Too few forecasts like this have reached their 85 percent day to say how often it holds${h ? ` (${h.n} so far)` : ''}.`;
  const rate = `In the last ${HOLD_DAYS} days, forecasts like this held their 85 percent day ${h.held} of ${h.n} times.`;
  return rare(h) ? `${rate} That is too rarely to lean on. ${whyText(h)}` : rate;
}
