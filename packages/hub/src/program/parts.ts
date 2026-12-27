/**
 * The parts of the program read that page a scope's items, each as one
 * spec (scope-set.ts): its condition, its order, its columns, and the line
 * a row becomes. The read of a part live and the worker that keeps it for
 * each scope and space (cells.ts) both read it from here, so the two never
 * differ.
 */
import { NOT_WORK } from '../forecast/not-work.ts';
import { ASKED, factWhere } from '../tracking/facts.ts';
import { AGING_DAYS } from '../tracking/item-parts.ts';
import { clip } from '../tracking/notices.ts';
import { questionLine, questionShort } from '../tracking/question-shape.ts';
import type { PartSpec, Term } from '../tracking/scope-set.ts';
import { OPEN_WAIT, TICKET_UNREADABLE, WAIT_LINKS, WAIT_NAME } from '../tracking/sql-rules.ts';
import type { Question } from '../tracking/state.ts';
import { parseTicket, waitsText } from '../tracking/tickets.ts';
import type { ItemLine } from './facts.ts';

export const ROOT = "coalesce(k.root, '')";
export const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
export const OPEN = "i.class in ('not-started', 'in-progress')";
/**
 * When an item last moved: its state's start, or its last activity when that
 * came first, as on a mirrored item, whose state starts when the hub copied
 * it and whose activity is its tracker's own last change (VAN-3076).
 */
export const MOVED = 'least(i.state_since, i.active_at)';
export const BASIC = 'i.key, i.title, i.state, (select w.slug from workspaces w where w.id = i.workspace_id) as ws';
/** An item's state as its kind names it to people, for a note. */
export const STATE_TEXT = "coalesce((select st ->> 'text' from item_kinds sk cross join jsonb_array_elements(sk.definition -> 'states') st where sk.id = i.kind_id and st ->> 'id' = i.state), i.state) as stext";

export const line = (r: Record<string, unknown>, note?: string): ItemLine => ({ key: String(r['key']), title: String(r['title']), state: String(r['state']), ...(note ? { note } : {}), ...(typeof r['ws'] === 'string' ? { workspace: r['ws'] } : {}) });
/** Whole days from a time or a day to today. */
export const days = (from: unknown, today: string): number => Math.max(0, Math.floor((Date.parse(`${today}T23:59:59Z`) - new Date(from as string | Date).getTime()) / 86_400_000));

const KEY: Term = { sql: 'i.key', kind: 'text' };
const SINCE: readonly Term[] = [{ sql: 'i.state_since', kind: 'time' }, KEY];
const FILED: readonly Term[] = [{ sql: 'i.created_at', kind: 'time' }, KEY];
/** The order a roadmap's open items are worked in. */
export const ROADMAP_ORDER: readonly Term[] = [{ sql: 'i.rank', kind: 'text', nulls: 'last' }, ...FILED];
const DUE = "coalesce(i.labels ->> 'due', i.labels ->> 'end')";
/** A day the hub wrote itself, as a literal. */
const dayLit = (today: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error(`not a day: ${today}`);
  return `'${today}'::date`;
};

/** One thing an item waits on, as the waits query answers it. */
interface WaitOn {
  readonly on: string | null;
  readonly unreadable: boolean;
}
const named = (t: string | null): string => (t === null ? 'an item' : t.startsWith('ticket:') ? (parseTicket(t)?.key ?? t) : t);

export const WAITS: PartSpec<ItemLine> = {
  part: 'waits',
  // The waits are read once for every candidate: what a waiting decision holds is worked out whole each time it is read, so a read of it for each item runs past any limit.
  head: (items) => `with on_waits as materialized (select l.item_id, json_agg(json_build_object('on', ${WAIT_NAME}, 'unreadable', l.target like 'ticket:%' and ${TICKET_UNREADABLE}) order by l.target) as on_
     from ${WAIT_LINKS} l where l.item_id = any(array(select i.id from ${items} and ${OPEN})) and ${OPEN_WAIT} group by 1)`,
  cond: () => `${OPEN} and i.id in (select item_id from on_waits)`,
  order: SINCE,
  select: `${BASIC}, (select o.on_ from on_waits o where o.item_id = i.id) as on_`,
  row: (x) => line(x, waitsText(((x['on_'] ?? []) as readonly WaitOn[]).map((o) => ({ key: named(o.on), unreadable: o.unreadable })))),
};

export const OVERDUE: PartSpec<ItemLine> = {
  part: 'dated',
  cond: (today) => `${OPEN} and ${WORK} and ${DUE} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${DUE} < ${dayLit(today)}::text`,
  order: [{ sql: DUE, kind: 'text' }, KEY],
  select: `${BASIC}, ${DUE} as due`,
  row: (r, today) => line(r, `due ${String(r['due'])}, ${days(r['due'], today)} days late`),
};

export const AGING: PartSpec<ItemLine> = {
  part: 'aging',
  cond: (today) => `i.class = 'in-progress' and ${WORK} and ${MOVED} < ${dayLit(today)} - ${AGING_DAYS}`,
  order: [{ sql: MOVED, kind: 'time' }, KEY],
  select: `${BASIC}, ${STATE_TEXT}, ${MOVED} as moved`,
  row: (r, today) => line(r, `${days(r['moved'], today)} days in ${String(r['stext'])}`),
};

/** Open work that took more than one run, the most first (VAN-0007): a size promises one sitting. */
export const OVERRUNS: PartSpec<ItemLine> = {
  part: 'overrun',
  cond: () => `${OPEN} and ${WORK} and i.runs > 1`,
  order: [{ sql: 'i.runs', kind: 'num', desc: true }, KEY],
  select: `${BASIC}, i.runs, i.labels ->> 'size' as size`,
  row: (x) => line(x, `${Number(x['runs'])} runs${x['size'] ? `, sized ${String(x['size'])}` : ', no size'}`),
};

export const ORPHANS: PartSpec<ItemLine> = {
  part: 'orphan',
  cond: () => factWhere('orphan'),
  order: SINCE,
  select: `${BASIC}, ${STATE_TEXT}, i.state_since`,
  row: (x, today) => line(x, `released, nobody has a turn, ${days(x['state_since'], today)} days in ${String(x['stext'])}`),
};

export const UNPROVEN: PartSpec<ItemLine> = {
  part: 'unproven',
  cond: () => factWhere('unproven'),
  order: SINCE,
  select: `${BASIC}, i.state_since, i.grade`,
  row: (x, today) => line(x, `done, ${String(x['grade'])}, awaits proof for ${days(x['state_since'], today)} days`),
};

/** The states a review holds, read once for every kind, never once an item. */
const REVIEW = "(i.kind_id, i.state) in (select rk.id, m ->> 'from' from item_kinds rk cross join jsonb_array_elements(rk.definition -> 'moves') m where rk.org_id = $1 and (coalesce((m ->> 'approval')::boolean, false) or coalesce((m ->> 'independent')::boolean, false)))";

export const ASKS: PartSpec<ItemLine> = {
  part: 'asks',
  cond: () => `${ROOT} not in ('proposal', 'request') and i.class <> 'done' and (${ASKED} or ${REVIEW})`,
  order: SINCE,
  select: `${BASIC}, i.state_since, ${ASKED} as question, (i.questions -> 0 ->> 'at')::timestamptz as asked_at, i.questions -> 0 as asked`,
  // The oldest open question is said whole, so a reader tells its person what is asked without opening the item.
  row: (x, today) => ({
    ...line(x, `${x['question'] ? 'a question' : 'a review'} waiting ${days(x['question'] ? x['asked_at'] : x['state_since'], today)} days${x['question'] && x['asked'] ? `: ${clip(questionLine(x['asked'] as Question), 240)}` : ''}`),
    ...(x['question'] && x['asked'] ? { asks: clip(questionShort(x['asked'] as Question), 160) } : {}),
  }),
};

export const PROPOSALS: PartSpec<ItemLine> = {
  part: 'proposal',
  cond: () => `${ROOT} = 'proposal' and i.class = 'not-started'`,
  order: FILED,
  select: `${BASIC}, i.created_at`,
  row: (x, today) => line(x, `waiting ${days(x['created_at'], today)} days`),
};

/** Open work no initiative reaches, oldest first, each with what it sits under. The part is kept exactly, from the items above each one. */
export const STRAY: PartSpec<ItemLine> = {
  part: 'stray',
  cond: () => `${OPEN} and ${WORK}`,
  order: FILED,
  select: `${BASIC}, (select u.key || ' ' || u.title || case when u.class in ('done', 'parked') then ', which is closed' else '' end from items u where u.id = i.parent_id) as under`,
  row: (x) => line(x, x['under'] ? `under ${String(x['under'])}` : 'under no epic'),
};
