/**
 * The queue of requests (VAN-3155 point 16): which lane each is in, whether
 * it waits on its asker or on the team, and how long the team has left. One
 * read says it for every row a list draws, and the same read orders the
 * list, writes a request's own lines, and counts the targets met and missed.
 */
import type { Db } from '../db/db.ts';
import { clockOf, nearDay } from '../day.ts';
import { forecastOf } from '../forecast/plan.ts';
import { workingText } from '../time/working.ts';
import { SOLVED_HEAD } from './hub-questions.ts';
import type { KindDef } from './kinds.ts';
import { itemLanes } from './lanes.ts';
import { LOOK_TEXT, type Blank } from './look-shape.ts';
import { looksOf } from './needs-look.ts';
import { natureOf } from './request-types.ts';
import { isRequest } from './risk.ts';
import { WAITS_SQL } from './next-step.ts';
import type { ItemState } from './state.ts';
import { nearest, requestTargets, TARGET_WORDS, type Target, type TargetName } from './targets.ts';

/** What a list says of an open request beside its own fields. */
export interface QueueFact {
  readonly lane?: string;
  /** Whose move it is: a question waits on the asker, or the team owes the next word. */
  readonly turn: 'team' | 'asker';
  /** The open target that runs out first. */
  readonly target?: { readonly what: TargetName; /** 3h 20m left, or 1h late. */ readonly left: string; readonly due?: string; readonly late?: true };
  /** For a change with no answer owed: the day its work is likely done. */
  readonly likely?: string;
  /** What its type asks and its words did not say, while it needs a look (VAN-3163). */
  readonly look?: readonly string[];
}

/** How long a target has, or how late it is, in working time. */
export const leftText = (t: Target, dayHours: number): string => (t.left > 0 ? `${workingText(t.left, dayHours)} left` : `${workingText(-t.left, dayHours)} late`);

/** The days the open work of some requests is likely done, the last of each request's, by the request's id. */
async function workForecasts(db: Db, orgId: string, ids: readonly string[]): Promise<Map<string, { p50: string; p85: string }>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ request: string; work: string }>(
    `select x.request, x.work from (select l.item_id as request, l.target as work from item_links l where l.rel = 'proof' and l.item_id = any($1::text[])
       union select l.target, l.item_id from item_links l where l.rel = 'came-from' and l.target = any($1::text[])) x
       join items i on i.id = x.work and i.class not in ('done', 'parked')`,
    [[...ids]],
  );
  if (!rows.length) return new Map();
  const { items } = await forecastOf(db, orgId);
  const out = new Map<string, { p50: string; p85: string }>();
  for (const { request, work } of rows) {
    const f = items[work];
    if (!f) continue;
    const had = out.get(request);
    out.set(request, { p50: had && had.p50 > f.p50 ? had.p50 : f.p50, p85: had && had.p85 > f.p85 ? had.p85 : f.p85 });
  }
  return out;
}

/** Which of these requests wait on their asker: a question stands to them, other than the hub's own of whether it is solved, or their team said it waits for them. */
export async function onTheirAsker(db: Db, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.query<{ id: string }>(
    `select i.id from item_rows i where i.id = any($1::text[]) and (${WAITS_SQL} or exists (select 1 from jsonb_array_elements(i.questions) q cross join jsonb_array_elements(q -> 'to') o
        where o ->> 'kind' = 'user' and o ->> 'id' = i.asker_id and not (q ->> 'by' is null and coalesce(q ->> 'header', '') = $2)))`,
    [[...ids], SOLVED_HEAD],
  );
  return new Set(rows.map((r) => r.id));
}

/** What the queue says of each of these open requests, by id. */
export async function queueFacts(db: Db, orgId: string, ids: readonly string[], now = Date.now()): Promise<Map<string, QueueFact>> {
  if (!ids.length) return new Map();
  const [lanes, targets, looks, onAsker] = await Promise.all([itemLanes(db, ids), requestTargets(db, orgId, ids, now), looksOf(db, ids), onTheirAsker(db, ids)]);
  const owed = new Map(ids.flatMap((id) => { const t = nearest(targets.get(id)); return t ? [[id, t] as const] : []; }));
  const likely = await workForecasts(db, orgId, ids.filter((id) => !owed.has(id)));
  return new Map(
    ids.map((id): [string, QueueFact] => {
      const [lane] = lanes.get(id) ?? [];
      const t = owed.get(id);
      const day = likely.get(id);
      return [id, {
        ...(lane ? { lane: lane.name } : {}),
        turn: onAsker.has(id) ? 'asker' : 'team',
        ...(t ? { target: { what: t.what, left: leftText(t, targets.get(id)!.dayHours), ...(t.due !== undefined ? { due: new Date(t.due).toISOString() } : {}), ...(t.state === 'missed' ? { late: true as const } : {}) } } : {}),
        ...(day ? { likely: day.p50 } : {}),
        ...(looks.has(id) ? { look: looks.get(id)!.map((b) => b.title) } : {}),
      }];
    }),
  );
}

/** A queue fact at the end of a request's row in text: its lane, its time, whose move it is, and whether it needs a look. */
export const queueWords = (q: QueueFact): string =>
  [...(q.lane ? [`lane ${q.lane}`] : []), ...(q.target ? [`${TARGET_WORDS[q.target.what]} ${q.target.left}`] : q.likely ? [`its work is likely done ${nearDay(q.likely)}`] : []), ...(q.turn === 'asker' ? ['waits on its asker'] : []), ...(q.look ? [`${LOOK_TEXT.toLowerCase()} (${q.look.join(', ')} blank)`] : [])].map((w) => `  ${w}`).join('');

/** The open requests of the spaces a reader works in, the nearest target first; those that wait on their asker, then those with no target, are not owed yet and come after. */
export async function nearestFirst(db: Db, orgId: string, spaces: readonly string[], kindId?: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>("select id from items where org_id = $1 and workspace_id = any($2::text[]) and asker_id is not null and class not in ('done', 'parked') and ($3::text is null or kind_id = $3)", [orgId, [...spaces], kindId ?? null]);
  const all = await requestTargets(db, orgId, rows.map((r) => r.id));
  return [...all]
    .flatMap(([id, t]) => { const n = nearest(t); return n ? [{ id, on: t.onAsker, due: n.due ?? Infinity, left: n.left }] : []; })
    .sort((a, b) => Number(a.on) - Number(b.on) || (a.due === b.due ? a.left - b.left : a.due - b.due) || a.id.localeCompare(b.id))
    .map((x) => x.id);
}

/** One target as a request's own page and text say it. */
export interface TargetLine {
  readonly what: TargetName;
  readonly state: Target['state'];
  readonly text: string;
  /** It ran out, or did before it was met. */
  readonly late?: true;
}

const lineOf = (t: Target, dayHours: number): TargetLine => ({
  what: t.what,
  state: t.state,
  text: t.ended === undefined ? `${leftText(t, dayHours)}${t.state === 'waiting' ? ', stopped while it waits on its asker' : ''}` : t.state === 'met' ? 'Met' : `Missed by ${workingText(-t.left, dayHours)}`,
  ...(t.state === 'missed' ? { late: true as const } : {}),
});

/** What a request's card says of its targets, of what a person still has to fill, and for a change, when its work is likely done. */
export async function requestCard(db: Db, def: KindDef, item: Pick<ItemState, 'id' | 'orgId' | 'class' | 'labels'>): Promise<{ readonly targets?: readonly TargetLine[]; readonly forecast?: string; readonly look?: readonly Blank[] }> {
  if (!isRequest(def)) return {};
  const open = item.class !== 'done' && item.class !== 'parked';
  const [t, work, look] = await Promise.all([requestTargets(db, item.orgId, [item.id]).then((m) => m.get(item.id)), open && natureOf(def, item.labels['type']) === 'change' ? workForecasts(db, item.orgId, [item.id]).then((m) => m.get(item.id)) : undefined, open ? looksOf(db, [item.id]).then((m) => m.get(item.id)) : undefined]);
  return {
    ...(t?.targets.length ? { targets: t.targets.map((x) => lineOf(x, t.dayHours)) } : {}),
    ...(work ? { forecast: `the work it became is likely done ${nearDay(work.p50)}, and by ${nearDay(work.p85)} at the latest` } : {}),
    ...(look ? { look } : {}),
  };
}

/** A card's targets in one line of text. */
export const targetsLine = (lines: readonly TargetLine[]): string => lines.map((l) => `${TARGET_WORDS[l.what]} ${l.text.charAt(0).toLowerCase()}${l.text.slice(1)}`).join('; ');

/** How far back the count of targets looks. */
const COUNT_DAYS = 90;

interface Counted {
  met: number;
  missed: number;
  open: number;
}

/** How many targets a kind's requests met and missed, by lane and type: its `#targets` part. A request is counted in the lane it is in now. */
export async function targetsPart(db: Db, orgId: string, at: string, kindId: string, now = Date.now()): Promise<string> {
  const from = new Date(now - COUNT_DAYS * 86_400_000);
  const rows = await db.query<{ id: string }>('select id from items where org_id = $1 and kind_id = $2 and asker_id is not null and created_at >= $3', [orgId, kindId, from]);
  const all = await requestTargets(db, orgId, rows.map((r) => r.id), now);
  const by = new Map<string, Map<TargetName, Counted>>();
  for (const t of all.values()) for (const x of t.targets) {
    const row = `${t.lane}  ${t.type ?? 'no type'}`;
    const names = by.get(row) ?? by.set(row, new Map()).get(row)!;
    const c = names.get(x.what) ?? names.set(x.what, { met: 0, missed: 0, open: 0 }).get(x.what)!;
    c[x.state === 'met' ? 'met' : x.state === 'missed' ? 'missed' : 'open']++;
  }
  const head = `${at} targets met and missed, by lane and type, for requests filed in the last ${COUNT_DAYS} days (as of ${clockOf(now)}; guide#targets)`;
  if (!by.size) return `${head}: none; no lane that asked here promises a first answer or a resolve`;
  const words = (names: Map<TargetName, Counted>): string => (['answer', 'resolve'] as const).flatMap((w) => { const c = names.get(w); return c ? [`${TARGET_WORDS[w]} ${c.met} met, ${c.missed} missed, ${c.open} still open`] : []; }).join('; ');
  return [`${head}:`, ...[...by].sort((a, b) => a[0].localeCompare(b[0])).map(([row, names]) => `  ${row}: ${words(names)}`)].join('\n');
}
