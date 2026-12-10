/**
 * A workspace's Journal tab (VAN-3083): it opens on today, reads one day
 * at a time, moves by day, and browses dates on a calendar that marks the
 * days written. A person edits a day by hand, sees its versions with who
 * wrote each and through which agent, compares one with the day as it
 * stands, and rolls back to any one; a rollback is a new version. The app
 * draws it (views/journal.tsx); every write goes through the journal routes
 * under /api/v1.
 */
import { renderDoc, RESTRICTED_CSS } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { clockOf, dayOf } from '../day.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { dayText, dayVersion, dayVersions, isDay, journalDays, type DayState, type DayVersion } from '../journal/store.ts';
import { MONTH } from './journal-days.ts';
import { areaOf, ownSpace } from '../areas/area.ts';
import { placedPassages, type PlacedPassage } from '../journal/passage.ts';

export interface JournalView {
  readonly slug: string;
  /** A person may write it: their own journal. A team journal only reads until its writer ships. */
  readonly writable: boolean;
  /** The hub has a model, so the editor offers small asks on a passage (VAN-5042 point 12). */
  readonly asks: boolean;
  readonly day: string;
  readonly today: string;
  readonly state: DayState;
  readonly versions: readonly DayVersion[];
  /** The month the calendar shows, YYYY-MM, and the days in it that have a page. */
  readonly month: string;
  readonly written: ReadonlySet<string>;
  /** An old version opened to read. */
  readonly viewing?: { readonly version: DayVersion; readonly text: string };
  /** An old version compared with the day as it stands. */
  readonly compare?: { readonly version: DayVersion; readonly diff: string };
  /** The same day in its person's restricted area, for them alone (VAN-2025): the day as parts in reading order, each moved passage back where it sat, and what else the area wrote that day. */
  readonly area?: { readonly slug: string; readonly parts: readonly DayPart[]; readonly rest: string };
}

/** A stretch of a day as its person reads it: open text, or a passage kept in their restricted area. */
export interface DayPart {
  readonly restricted: boolean;
  readonly text: string;
}

/**
 * Sets each moved passage back where it sat on the open day (VAN-2025): after the words it followed,
 * when they still read there once. A passage whose place is gone, and whatever else the area wrote
 * that day, is the rest.
 */
export function interlace(open: string, area: string, placed: readonly PlacedPassage[]): { parts: DayPart[]; rest: string } {
  let rest = area;
  const cuts: { at: number; text: string }[] = [];
  for (const x of placed) {
    const inArea = rest.indexOf(x.text);
    if (inArea < 0) continue;
    const found = x.anchor ? open.indexOf(x.anchor) : 0;
    if (found < 0 || (x.anchor && open.indexOf(x.anchor, found + 1) >= 0)) continue;
    cuts.push({ at: x.anchor ? found + x.anchor.length : 0, text: x.text });
    rest = `${rest.slice(0, inArea).trimEnd()}\n\n${rest.slice(inArea + x.text.length).trimStart()}`.trim();
  }
  cuts.sort((a, b) => a.at - b.at);
  const parts: DayPart[] = [];
  let from = 0;
  for (const c of cuts) {
    const before = open.slice(from, c.at).trim();
    if (before) parts.push({ restricted: false, text: before });
    parts.push({ restricted: true, text: c.text });
    from = c.at;
  }
  const tail = open.slice(from).trim();
  if (tail) parts.push({ restricted: false, text: tail });
  return { parts, rest: rest.trim() };
}

/** The day in the reader's own area, when the journal is their personal one and the area wrote that day. */
async function areaDay(ctx: AppContext, ws: AccessibleWorkspace, readerId: string, day: string, open: string): Promise<JournalView['area']> {
  if (ws.kind !== 'personal' || ws.owner_user_id !== readerId) return undefined;
  const area = await areaOf(ctx.db, ws.org_id, readerId);
  if (!area || area.disabled_at) return undefined;
  const text = (await dayText(ctx, { id: area.id, org_id: ws.org_id }, day)).text.trim();
  return text ? { slug: area.slug, ...interlace(open, text, await placedPassages(ctx, area.id, day)) } : undefined;
}

/** What the Journal tab shows for the query it was opened with: ?day, ?month, ?v (a version to read), ?cmp (a version to compare). */
export async function journalView(ctx: AppContext, ws: AccessibleWorkspace, q: Readonly<Record<string, string | undefined>>, readerId: string): Promise<JournalView> {
  const today = dayOf();
  // A restricted area writes few days: it opens on the last one it wrote, never on an empty today (VAN-2025).
  const last = ws.kind === 'area' && !q['day'] ? (await journalDays(ctx, ws.id, {}, 1))[0]?.day : undefined;
  const day = q['day'] && isDay(q['day']) ? q['day'] : (last ?? today);
  const month = q['month'] && MONTH.test(q['month']) ? q['month'] : day.slice(0, 7);
  const [state, versions, days] = await Promise.all([dayText(ctx, ws, day), dayVersions(ctx, ws.id, day, 100), journalDays(ctx, ws.id, { from: `${month}-01`, to: `${month}-31` }, 31)]);
  const pick = async (id: string | undefined): Promise<{ version: DayVersion; text: string } | undefined> => (id ? dayVersion(ctx, ws, day, id).catch(() => undefined) : undefined);
  const viewing = await pick(q['v']);
  const old = await pick(q['cmp']);
  const compare = old ? { version: old.version, diff: unifiedDiff(`version of ${clockOf(old.version.createdAt)}`, old.text, 'as it stands', state.text) } : undefined;
  const area = await areaDay(ctx, ws, readerId, day, state.text);
  // The owner's calendar marks a day their area wrote too, so a day that is all restricted still shows as written.
  const own = ws.kind === 'personal' && ws.owner_user_id === readerId ? await areaOf(ctx.db, ws.org_id, readerId) : undefined;
  const areaDays = own && !own.disabled_at ? await journalDays(ctx, own.id, { from: `${month}-01`, to: `${month}-31` }, 31) : [];
  return { ...(area ? { area } : {}), slug: ws.slug, writable: ownSpace(ws) && ws.role === 'author', asks: Boolean(ctx.ai), day, today, state, versions, month, written: new Set([...days, ...areaDays].map((d) => d.day)), ...(viewing ? { viewing } : {}), ...(compare ? { compare } : {}) };
}

/** A version as the tab lists it: when, who wrote it and how, and whether it rolled the day back. */
export interface JournalLine {
  readonly id: string;
  readonly when: string;
  readonly who: string;
  readonly rollback: boolean;
}

/** What the Journal tab draws: the day's body, its versions, and the month's calendar. Text arrives drawn as HTML. */
export interface JournalModel {
  readonly slug: string;
  readonly writable: boolean;
  /** The editor offers Reword, Title, and Summary on a passage. */
  readonly asks: boolean;
  readonly day: string;
  readonly today: string;
  readonly month: string;
  /** The days of the month that have a page. */
  readonly written: readonly string[];
  /** The day as it stands, for the editor, and the revision a save is checked against. */
  readonly text: string;
  readonly revision: string;
  /** Its last write, when it has one. */
  readonly last?: JournalLine;
  readonly versions: readonly JournalLine[];
  readonly body:
    | { readonly kind: 'compare'; readonly at: JournalLine; readonly diff: string }
    | { readonly kind: 'read'; readonly at: JournalLine; readonly html: string }
    | { readonly kind: 'day'; readonly parts: readonly { readonly restricted: boolean; readonly html: string }[]; readonly rest?: string; readonly area?: string };
}

const line = (x: DayVersion): JournalLine => ({ id: x.id, when: clockOf(x.createdAt), who: `${x.author ?? 'someone'} ${x.agent ? `via ${x.agent}` : 'by hand'}`, rollback: Boolean(x.rollbackOf) });

/** The day's body: an old version beside the day, one old version, or the day with its restricted passages back in place. */
function journalBody(v: JournalView): JournalModel['body'] {
  if (v.compare) return { kind: 'compare', at: line(v.compare.version), diff: v.compare.diff };
  if (v.viewing) return { kind: 'read', at: line(v.viewing.version), html: renderDoc(`journal-${v.day}`, v.viewing.text).html };
  const placed = v.area?.parts.some((x) => x.restricted) ?? false;
  const parts = placed
    ? v.area!.parts.map((x, i) => ({ restricted: x.restricted, html: renderDoc(`journal-${x.restricted ? 'area-' : ''}${v.day}-${i}`, x.text).html }))
    : v.state.text.trim() ? [{ restricted: false, html: renderDoc(`journal-${v.day}`, v.state.text).html }] : [];
  return { kind: 'day', parts, ...(v.area?.rest ? { rest: renderDoc(`journal-area-${v.day}`, v.area.rest).html } : {}), ...(v.area ? { area: v.area.slug } : {}) };
}

/** The Journal tab's model, for the app. */
export function journalModel(v: JournalView): JournalModel {
  return {
    slug: v.slug,
    writable: v.writable,
    asks: v.asks,
    day: v.day,
    today: v.today,
    month: v.month,
    written: [...v.written].sort(),
    text: v.state.text,
    revision: v.state.revision,
    ...(v.state.head ? { last: line(v.state.head) } : {}),
    versions: v.versions.map(line),
    body: journalBody(v),
  };
}

/** The Journal tab's own look; every value names a token. */
export const JOURNAL_CSS = `
.jr{display:flex;flex-direction:column;gap:18px}
.jr-nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.jr-nav h2{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);letter-spacing:-.01em}
.jr-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,280px);gap:32px;align-items:start}
.jr-day{min-width:0;display:flex;flex-direction:column;gap:12px}
.jr-meta,.jr-hint,.jr-cal-key{margin:0;color:var(--muted);font-size:var(--fs-s)}
.jr-note{padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-s)}
${RESTRICTED_CSS}
.jr-area{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--bad-line);border-left-width:3px;border-radius:var(--r-m);background:var(--bad-bg)}
.jr-area-tag{display:inline-flex;align-items:center;gap:6px;margin:0;color:var(--bad-ink);font:650 var(--fs-xs)/1 var(--sans);letter-spacing:.06em;text-transform:uppercase}
.jr-diff{margin:0;padding:12px;border-radius:var(--r-m);background:var(--sunken);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.jr-edit summary{list-style:none;display:inline-flex;gap:6px;cursor:pointer}
.jr-edit summary::-webkit-details-marker{display:none}
.jr-edit form{display:flex;flex-direction:column;gap:10px;margin-top:10px}
.jr-edit textarea{width:100%;min-height:320px;font:var(--fs-m)/1.55 var(--mono);resize:vertical}
.jr-edit-acts{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.jr-ask{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.jr-side{display:flex;flex-direction:column;gap:20px}
.jr-cal{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:12px}
.jr-cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.jr-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:var(--fs-s)}
.jr-cal-grid>span{color:var(--muted);font-size:var(--fs-xs);padding:2px 0}
.jr-cal-grid a{position:relative;display:flex;align-items:center;justify-content:center;min-height:32px;border-radius:var(--r-s);color:var(--ink2);text-decoration:none}
.jr-cal-grid a:hover{background:var(--hover)}
.jr-cal-grid a.on{color:var(--ink);font-weight:650}
.jr-cal-grid a.on::after{content:"";position:absolute;bottom:4px;width:4px;height:4px;border-radius:var(--r-pill);background:var(--accent)}
.jr-cal-grid a.today{box-shadow:inset 0 0 0 1px var(--line2)}
.jr-cal-grid a[aria-current=date]{background:var(--accent-soft);color:var(--accent-ink)}
.jr-versions{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.jr-versions li{display:grid;grid-template-columns:1fr;gap:2px;padding:8px 10px;border-radius:var(--r-m)}
.jr-versions li:hover{background:var(--hover)}
.jr-v-when{font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.jr-v-who{color:var(--muted);font-size:var(--fs-s)}
.jr-v-acts{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:var(--fs-s)}
@media (max-width:860px){.jr-body{grid-template-columns:minmax(0,1fr)}}
`;
