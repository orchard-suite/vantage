/**
 * The parts of a program read each item may fall in, kept with the item's
 * facts (VAN-3123 points 1 and 2), so a part reads its few candidates by
 * index and never scans every item of a scope's tree.
 *
 * A part keeps candidates, never the answer: each rule reads only the
 * item's own row, its kind, its own links, and the items above it, which
 * every change reaches through the feed or a kind's mark. The read applies
 * its exact condition to the candidates, so a fact that reads something
 * else (a ticket, a run, a release, a record) is still read live, and a
 * kept candidate is never wrong, only one more row to test. Each rule holds
 * every item its part's exact condition can hold.
 *
 * A rule that reads the clock names when it next changes in `PART_CLOCK`,
 * and the facts pass works the row out again then.
 */
import { NOT_WORK } from '../forecast/not-work.ts';
import { LEAD_DAYS } from '../web/room-words.ts';

/** The days the pulse counts what shipped, and the days it counts what was filed. */
export const PULSE_DAYS = 14;
export const FILED_DAYS = 7;
/** The days a closing lag is measured over. */
export const CLOSING_DAYS = 90;
/** Work under way with no move for this many days is aging. */
export const AGING_DAYS = 14;

const ROOT = "coalesce(k.root, '')";
const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
/** Open as the program read counts it. */
const OPEN = "i.class in ('not-started', 'in-progress')";
/** When an item last moved, as the program read reads it. */
const MOVED = 'least(i.state_since, i.active_at)';
/** Aging is read against a day; a candidate starts two days early, so no zone's day can come before it. */
const AGING_FROM = `${MOVED} + make_interval(days => ${AGING_DAYS - 2})`;
const RECENT_DAYS = Math.max(PULSE_DAYS, LEAD_DAYS);
const IN_STREAM_DEPTH = 50;

/** Each part, and the rule an item is its candidate by (aliased `i`, its kind `k`). */
export const PARTS = {
  roadmap: "k.root = 'roadmap-item'",
  milestone: `k.root = 'milestone' and ${OPEN}`,
  // What it waits on, or the records it rests on, which a ruling may hold it on.
  waits: `${OPEN} and (exists (select 1 from item_links pl where pl.item_id = i.id and pl.rel in ('waits-on', 'decision')) or exists (select 1 from item_links pl where pl.item_id = i.parent_id and pl.rel = 'decision') or exists (select 1 from links pc where pc.source_kind = 'item' and pc.source_id = i.id and pc.rel = 'cites' and pc.target_id is not null))`,
  dated: `${OPEN} and ${WORK} and coalesce(i.labels ->> 'due', i.labels ->> 'end') ~ '^\\d{4}-\\d{2}-\\d{2}$'`,
  aging: `i.class = 'in-progress' and ${WORK} and ${AGING_FROM} < now()`,
  overrun: `${OPEN} and ${WORK} and i.runs > 1`,
  orphan: "i.class not in ('done', 'parked') and exists (select 1 from item_links pl where pl.item_id = i.id and pl.rel = 'proof' and pl.target like 'commit:%')",
  unproven: "i.class = 'done' and i.grade in ('attested', 'approved')",
  asks: `${ROOT} not in ('proposal', 'request') and i.class <> 'done' and (jsonb_array_length(i.questions) > 0 or exists (select 1 from jsonb_array_elements(k.definition -> 'moves') pm where pm ->> 'from' = i.state and (coalesce((pm ->> 'approval')::boolean, false) or coalesce((pm ->> 'independent')::boolean, false))))`,
  proposal: "k.root = 'proposal' and i.class = 'not-started'",
  risk: `k.root = 'risk' and ${OPEN}`,
  request: "k.root = 'request' and i.class = 'not-started'",
  insight: "k.root = 'insight' and i.class = 'not-started'",
  // Open work no initiative reaches: up its parents, every one open, to a top that lines up as an epic. The items above it reach it when they change.
  stray: `${OPEN} and ${WORK} and not exists (with recursive up(id, parent_id, class, kind_id, d) as (
      select i.id, i.parent_id, i.class, i.kind_id, 0
      union all select pu.id, pu.parent_id, pu.class, pu.kind_id, up.d + 1 from up join items pu on pu.id = up.parent_id where pu.class in ('not-started', 'in-progress') and up.d < ${IN_STREAM_DEPTH})
    select 1 from up join item_kinds uk on uk.id = up.kind_id where up.parent_id is null and uk.root = 'roadmap-item')`,
  claimed: `${OPEN} and i.claim_agent is not null and i.claim_until > now()`,
  delegated: `${OPEN} and i.delegated_by is not null`,
  recent: `(i.state_since > now() - make_interval(days => ${RECENT_DAYS}) or i.created_at > now() - make_interval(days => ${FILED_DAYS}))`,
  closing: `i.class = 'done' and i.state_since > now() - make_interval(days => ${CLOSING_DAYS}) and exists (select 1 from item_links pl where pl.item_id = i.id and pl.rel = 'proof' and pl.target like 'release:%')`,
} as const;

export type Part = keyof typeof PARTS;

/** The parts an item is a candidate of, as a text array. */
export const PARTS_SQL = `array_remove(array[${Object.entries(PARTS)
  .map(([name, rule]) => `case when ${rule} then '${name}' end`)
  .join(', ')}]::text[], null)`;

/** When a part that reads the clock next changes for the item: its aging starts, it leaves the pulse's shipped days or its lead, or it leaves the closing lag. A claim's end is the facts' own. */
export const PART_CLOCK = `least(
    case when i.class = 'in-progress' and ${WORK} and ${AGING_FROM} >= now() then ${AGING_FROM} end,
    case when i.state_since > now() - make_interval(days => ${PULSE_DAYS}) then i.state_since + make_interval(days => ${PULSE_DAYS}) end,
    case when i.state_since > now() - make_interval(days => ${RECENT_DAYS}) then i.state_since + make_interval(days => ${RECENT_DAYS}) end,
    case when i.created_at > now() - make_interval(days => ${FILED_DAYS}) then i.created_at + make_interval(days => ${FILED_DAYS}) end,
    case when i.class = 'done' and i.state_since > now() - make_interval(days => ${CLOSING_DAYS}) then i.state_since + make_interval(days => ${CLOSING_DAYS}) end)`;
