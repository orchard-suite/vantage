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
import { clockOf, dayOf, wallOf } from '../day.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { dayText, dayVersion, dayVersions, isDay, journalDays, type DayState, type DayVersion } from '../journal/store.ts';
import { MONTH, type JournalWrite } from './journal-days.ts';
import { areaOf, ownSpace } from '../areas/area.ts';
import { placedPassages, type PlacedPassage } from '../journal/passage.ts';
import { realUserId, type Principal } from '../auth/principal.ts';
import { countNotes, dayNotes, type NoteWho } from '../journal/notes.ts';
import { readPrefs } from '../prefs/repo.ts';
import { journalDelivered, type JournalDelivery } from './journal-delivered.ts';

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
  /** The month the calendar shows, YYYY-MM, and the days in it that have a page, each with its size in bytes. */
  readonly month: string;
  readonly written: ReadonlyMap<string, number>;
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
  const [state, versions, days] = await Promise.all([dayText(ctx, ws, day), dayVersions(ctx, ws.id, day, 500), journalDays(ctx, ws.id, { from: `${month}-01`, to: `${month}-31` }, 31)]);
  const pick = async (id: string | undefined): Promise<{ version: DayVersion; text: string } | undefined> => (id ? dayVersion(ctx, ws, day, id).catch(() => undefined) : undefined);
  const viewing = await pick(q['v']);
  const old = await pick(q['cmp']);
  const compare = old ? { version: old.version, diff: unifiedDiff(`version of ${clockOf(old.version.createdAt)}`, old.text, 'as it stands', state.text) } : undefined;
  const area = await areaDay(ctx, ws, readerId, day, state.text);
  // The owner's calendar marks a day their area wrote too, so a day that is all restricted still shows as written, with the area's size added.
  const own = ws.kind === 'personal' && ws.owner_user_id === readerId ? await areaOf(ctx.db, ws.org_id, readerId) : undefined;
  const areaDays = own && !own.disabled_at ? await journalDays(ctx, own.id, { from: `${month}-01`, to: `${month}-31` }, 31) : [];
  return { ...(area ? { area } : {}), slug: ws.slug, writable: ownSpace(ws) && ws.role === 'author', asks: Boolean(ctx.ai), day, today, state, versions, month, written: sizes([...days, ...areaDays]), ...(viewing ? { viewing } : {}), ...(compare ? { compare } : {}) };
}

const sizes = (days: readonly { readonly day: string; readonly size: number }[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const d of days) if (d.size > 0) out.set(d.day, (out.get(d.day) ?? 0) + d.size);
  return out;
};

/** A version as the tab lists it: when, who wrote it and how, and whether it rolled the day back. */
export interface JournalLine extends JournalWrite {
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
  /** The days of the month that have a page, oldest first, each with its size in bytes. */
  readonly days: readonly { readonly day: string; readonly size: number }[];
  /** The subjects of what the body shows, in reading order, each with the anchor its heading carries. */
  readonly subjects: readonly { readonly id: string; readonly text: string }[];
  /** How many words the day holds, restricted passages its reader sees included. */
  readonly words: number;
  /** The day as it stands, for the editor, and the revision a save is checked against. */
  readonly text: string;
  readonly revision: string;
  /** Its last write, when it has one. */
  readonly last?: JournalLine;
  readonly versions: readonly JournalLine[];
  /** What the reader's jobs delivered on the day, oldest first, each placed among its subjects (VAN-5071); shown, never written into the day. */
  readonly delivered: readonly JournalDelivery[];
  /** The notes under the day (JNL-5005): how many it has, and, for a reader who shows them, each subject's, placed by its heading. */
  readonly notes: { readonly count: number; readonly shown: readonly JournalNotes[] };
  readonly body:
    | { readonly kind: 'compare'; readonly at: JournalLine; readonly diff: string }
    | { readonly kind: 'read'; readonly at: JournalLine; readonly html: string }
    | { readonly kind: 'day'; readonly parts: readonly { readonly restricted: boolean; readonly html: string }[]; readonly rest?: string; readonly area?: string };
}

/** One subject's notes: the anchor of its heading on the day, when the day still has it, and each fact with who did it. */
export interface JournalNotes {
  readonly subject: string;
  readonly at?: string;
  readonly facts: readonly { readonly id: string; readonly who: NoteWho; readonly html: string }[];
}

const line = (x: DayVersion): JournalLine => {
  const wall = wallOf(x.createdAt);
  return { id: x.id, when: clockOf(x.createdAt), who: `${x.author ?? 'someone'} ${x.agent ? `via ${x.agent}` : 'by hand'}`, writer: x.agent ?? 'by hand', on: wall.toISOString().slice(0, 10), minute: wall.getUTCHours() * 60 + wall.getUTCMinutes(), size: x.size, rollback: Boolean(x.rollbackOf) };
};

type Body = JournalModel['body'];
type Subject = JournalModel['subjects'][number];

const drawn = (key: string, text: string): { html: string; subjects: Subject[] } => {
  const r = renderDoc(key, text);
  return { html: r.html, subjects: r.headings.filter((h) => h.level === 2).map((h) => ({ id: h.id, text: h.text })) };
};

const wordsIn = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** The day's body and its subjects: an old version beside the day, one old version, or the day with its restricted passages back in place. */
function journalBody(v: JournalView): { body: Body; subjects: Subject[] } {
  if (v.compare) return { body: { kind: 'compare', at: line(v.compare.version), diff: v.compare.diff }, subjects: [] };
  if (v.viewing) {
    const d = drawn(`journal-${v.day}`, v.viewing.text);
    return { body: { kind: 'read', at: line(v.viewing.version), html: d.html }, subjects: d.subjects };
  }
  const placed = v.area?.parts.some((x) => x.restricted) ?? false;
  const parts = placed
    ? v.area!.parts.map((x, i) => ({ restricted: x.restricted, ...drawn(`journal-${x.restricted ? 'area-' : ''}${v.day}-${i}`, x.text) }))
    : v.state.text.trim() ? [{ restricted: false, ...drawn(`journal-${v.day}`, v.state.text) }] : [];
  const rest = v.area?.rest ? drawn(`journal-area-${v.day}`, v.area.rest) : undefined;
  return {
    body: { kind: 'day', parts: parts.map((x) => ({ restricted: x.restricted, html: x.html })), ...(rest ? { rest: rest.html } : {}), ...(v.area ? { area: v.area.slug } : {}) },
    subjects: [...parts.flatMap((x) => x.subjects), ...(rest?.subjects ?? [])],
  };
}

/** The Journal tab's model, for the app. */
export function journalModel(v: JournalView): JournalModel {
  const { body, subjects } = journalBody(v);
  const own = v.area ? v.area.parts.filter((x) => x.restricted).map((x) => x.text).join(' ') + ' ' + v.area.rest : '';
  return {
    slug: v.slug,
    writable: v.writable,
    asks: v.asks,
    day: v.day,
    today: v.today,
    month: v.month,
    days: [...v.written].sort(([a], [b]) => a.localeCompare(b)).map(([day, size]) => ({ day, size })),
    subjects,
    words: wordsIn(v.viewing ? v.viewing.text : `${v.state.text} ${own}`),
    text: v.state.text,
    revision: v.state.revision,
    ...(v.state.head ? { last: line(v.state.head) } : {}),
    versions: v.versions.map(line),
    delivered: [],
    notes: { count: 0, shown: [] },
    body,
  };
}

/** A heading's words as they read, a link by its text. */
const plain = (text: string): string => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim().toLowerCase();

/** The notes under the day: how many, and each subject's where the reader shows them. */
async function notesUnder(ctx: AppContext, ws: AccessibleWorkspace, day: string, subjects: readonly Subject[], show: boolean): Promise<JournalModel['notes']> {
  if (!show) return { count: await countNotes(ctx.db, ws.id, day), shown: [] };
  const notes = await dayNotes(ctx.db, ws.id, day);
  const by = new Map<string, JournalNotes & { facts: JournalNotes['facts'][number][] }>();
  for (const x of notes) {
    const key = plain(x.subject);
    const at = subjects.find((s) => plain(s.text) === key)?.id;
    const held = by.get(key) ?? { subject: x.subject, ...(at ? { at } : {}), facts: [] };
    held.facts.push({ id: x.id, who: x.who, html: renderDoc(`note-${x.id}`, x.text).html });
    by.set(key, held);
  }
  return { count: notes.length, shown: [...by.values()] };
}

/** The Journal tab as its reader sees it: the day, and on the day as it stands what their jobs delivered on it and the notes under it. */
export async function journalPage(ctx: AppContext, ws: AccessibleWorkspace, q: Readonly<Record<string, string | undefined>>, p: Principal): Promise<JournalModel> {
  const reader = realUserId(p);
  const v = await journalView(ctx, ws, q, reader);
  const m = journalModel(v);
  if (m.body.kind !== 'day') return m;
  const show = (await readPrefs(ctx.dbRead, reader))['journal.notes'] === 'show';
  const [delivered, notes] = await Promise.all([journalDelivered(ctx, p, ws, v.day, v.state, v.versions, m.subjects), notesUnder(ctx, ws, v.day, m.subjects, show)]);
  return { ...m, delivered, notes };
}

/** The Journal tab's own look; every color names a token. */
export const JOURNAL_CSS = `
.jr{display:flex;flex-direction:column;gap:22px;min-width:0;width:100%;max-width:1240px;margin:0 auto}
.jr .sp{flex:1}
.jr-year{color:var(--faint)}
.jr .psub b{color:var(--ink);font-weight:var(--w-strong)}
.jr-daypulse{max-width:520px;margin-top:28px;padding-top:16px;border-top:1px solid var(--line)}
.jr-pick .pop{left:auto;right:0;width:min(680px,calc(100cqw - 48px));padding:14px}
.jr-pl-head{display:flex;align-items:center;gap:6px;margin-bottom:10px;color:var(--muted);font-size:var(--fs-s)}
.jr-pl-head b{color:var(--ink);font-size:var(--fs-m);font-weight:var(--w-strong)}
.jr-chart{position:relative}
.jr-ribbon{display:grid;grid-template-columns:repeat(31,minmax(0,1fr));gap:3px}
.jr-ribbon a{display:flex;flex-direction:column;gap:6px;height:88px;border-radius:var(--r-xs);text-decoration:none;color:var(--muted);font:500 var(--fs-xs)/1 var(--font);text-align:center;font-variant-numeric:tabular-nums}
.jr-ribbon a b{flex:1;min-height:0;display:flex;align-items:flex-end}
.jr-ribbon a i{display:block;width:100%;min-height:2px;border-radius:var(--r-xs) var(--r-xs) var(--r-2xs) var(--r-2xs);background:var(--line2)}
.jr-ribbon a span{flex:none;height:11px}
.jr-ribbon a.on i{background:color-mix(in srgb,var(--ink) 22%,transparent)}
.jr-ribbon a.we i{opacity:.7}
.jr-ribbon a.fut i{background:none;border-bottom:1px dotted var(--line2);border-radius:0;opacity:.7}
.jr-ribbon a.cur i{background:var(--accent);opacity:1}
.jr-ribbon a.cur span{color:var(--accent-ink);font-weight:700}
.jr-ribbon a span.today{color:var(--ink);font-weight:700}
.jr-ribbon a.we span{font-weight:400}
.jr-ribbon a:hover i{filter:brightness(.9)}
.jr-ribbon a:focus-visible{outline:none;box-shadow:var(--ring)}
.jr-tip{position:absolute;bottom:calc(100% + 6px);transform:translateX(-50%);z-index:4;padding:6px 8px;border-radius:var(--r-s);background:var(--ink);color:var(--panel);font:500 var(--fs-s)/1.4 var(--font);white-space:nowrap;pointer-events:none}
.jr-dp{position:relative;height:64px;border-bottom:1px solid var(--line)}
.jr-dp i{position:absolute;bottom:0;width:3px;margin-left:-1px;border-radius:var(--r-2xs) var(--r-2xs) 0 0;outline:none}
.jr-dp i:focus-visible{box-shadow:var(--ring)}
.jr-dp-next{position:absolute;top:0;bottom:0;right:0;border-left:1px dashed var(--line2);background:repeating-linear-gradient(135deg,transparent 0 5px,color-mix(in srgb,var(--line) 70%,transparent) 5px 6px)}
.jr-dp-next span{position:absolute;top:-2px;left:4px;z-index:1;padding:0 3px;border-radius:var(--r-2xs);background:var(--panel);color:var(--muted);font:500 var(--fs-xs) var(--font)}
.jr-dp-hours{position:relative;height:14px;margin-top:6px;color:var(--muted);font:500 var(--fs-xs)/1 var(--font)}
.jr-dp-hours span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.jr-dp-hours span:first-child{transform:none}
.jr-dp-hours span.end{transform:translateX(-100%)}
.jr-dp-none{margin:0;padding:22px 0;border-bottom:1px solid var(--line);color:var(--muted);font-size:var(--fs-s)}
.jr-legend{display:grid;grid-template-columns:repeat(2,minmax(0,max-content));gap:4px 14px;margin:8px 0 0;padding:0;list-style:none;color:var(--muted);font-size:var(--fs-xs)}
.jr-legend li{display:inline-flex;align-items:center;gap:5px}
.jr-legend i{flex:none;width:8px;height:8px;border-radius:var(--r-2xs)}
.jr-legend i.dl{width:7px;height:7px;margin:0 1px;background:var(--path-violet);transform:rotate(45deg)}
.jr-dp-dl{position:absolute;top:0;bottom:-5px;width:9px;margin-left:-4px;outline:none}
.jr-dp-dl::before{content:'';position:absolute;top:0;bottom:5px;left:4px;width:1px;background:color-mix(in srgb,var(--path-violet) 35%,transparent)}
.jr-dp-dl::after{content:'';position:absolute;bottom:0;left:0;width:9px;height:9px;border-radius:var(--r-2xs);background:var(--path-violet);transform:rotate(45deg)}
.jr-dp-dl:focus-visible::after{box-shadow:var(--ring)}
.jr-body{display:grid;grid-template-columns:256px minmax(0,1fr);gap:48px;align-items:start;padding-top:8px;border-top:1px solid var(--line)}
.jr-side{position:sticky;top:calc(var(--topbar) + 16px);max-height:calc(100vh - 32px - var(--topbar));display:flex;flex-direction:column;min-height:0}
.jr-tabs{display:flex;gap:2px;margin:10px 0;padding:4px;border-radius:var(--r-m);background:var(--sunken)}
.jr-tabs button{flex:1;height:26px;border:0;border-radius:var(--r-s);background:none;color:var(--muted);font:500 var(--fs-s) var(--font);cursor:pointer}
.jr-tabs button[aria-selected=true]{background:var(--raise);color:var(--ink);box-shadow:var(--shadow),0 0 0 1px var(--line)}
.jr-tabs em{margin-left:4px;font-style:normal;color:var(--faint);font-variant-numeric:tabular-nums}
.jr-pane{min-height:0;overflow:auto;padding-right:4px}
.jr-none{margin:8px;color:var(--muted);font-size:var(--fs-s)}
.jr-foot{margin:10px 0 0;padding-top:10px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-xs)}
.jr-ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.jr-ol a{display:grid;grid-template-columns:20px minmax(0,1fr);gap:4px;padding:6px 8px 6px 6px;border-left:2px solid transparent;border-radius:var(--r-s);color:var(--ink2);font-size:12.5px;line-height:1.35;text-decoration:none}
.jr-ol a:hover{background:var(--hover)}
.jr-ol a.on{border-left-color:var(--accent);background:var(--accent-soft);color:var(--ink)}
.jr-ol small{color:var(--faint);font:500 var(--fs-xs)/1.6 var(--font);font-variant-numeric:tabular-nums}
.jr-ol a.dl{color:var(--path-violet);font-weight:500}
.jr-ol a.dl>small{display:flex;justify-content:flex-end;align-items:flex-start;padding:5px 5px 0 0}
.jr-ol a.dl>small i{display:block;width:7px;height:7px;border-radius:var(--r-2xs);background:var(--path-violet);transform:rotate(45deg)}
.jr-ol a.dl span small{display:block;color:var(--muted);font-weight:400}
.jr-ol a.dl.on{border-left-color:var(--path-violet);background:color-mix(in srgb,var(--path-violet) 9%,transparent)}
.jr-dl-end{max-width:68ch;font-size:15.5px}
.jr-dl-end:empty{display:none}
.jr-dl{--dl:var(--path-violet);margin:14px 0;border:1px solid color-mix(in srgb,var(--dl) 28%,var(--line));border-left:3px solid var(--dl);border-radius:var(--r-m);background:color-mix(in srgb,var(--dl) 7%,var(--panel));font-size:var(--fs-m);line-height:1.5;scroll-margin-top:calc(var(--topbar) + 16px)}
.jr-dl-head{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border:0;border-radius:var(--r-m);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.jr-dl.kept .jr-dl-head{cursor:default}
.jr-dl-head:focus-visible{outline:none;box-shadow:var(--ring)}
.jr-dl-ic{flex:none;display:grid;place-items:center;width:24px;height:24px;border-radius:var(--r-s);background:var(--dl);color:var(--on-accent)}
.jr-dl-t{flex:1;min-width:0;display:flex;flex-direction:column}
.jr-dl-t b{font-weight:var(--w-strong)}
.jr-dl-t span{overflow:hidden;color:var(--muted);font-size:var(--fs-s);white-space:nowrap;text-overflow:ellipsis}
.jr-dl-need,.jr-dl-only{flex:none;padding:0 7px;border:1px solid var(--warn-line);border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink);font:600 var(--fs-xs)/18px var(--font);white-space:nowrap}
.jr-dl-only{border-color:var(--line);background:var(--sunken);color:var(--ink2)}
.jr-dl-chev{flex:none;display:inline-flex;align-items:center;gap:3px;color:var(--dl);font:600 var(--fs-s) var(--font)}
.jr-dl.open .jr-dl-chev svg{transform:rotate(180deg)}
.jr-dl-body{padding:12px 16px 12px 46px;border-top:1px solid color-mix(in srgb,var(--dl) 28%,var(--line));border-radius:0 0 var(--r-m) 0;background:var(--panel)}
.jr-text .jr-dl-text,.jr-dl-text{max-width:none;font-size:var(--fs-m);line-height:1.6}
.jr-dl-text h1:first-child{display:none}
.jr-text .jr-dl-text h2,.jr-dl-text h2,.jr-dl-text h3{margin:14px 0 4px;color:var(--muted);font:600 var(--fs-xs)/1.4 var(--font);letter-spacing:.06em;text-transform:uppercase}
.jr-dl-text>:first-child,.jr-dl-text>h1:first-child+*{margin-top:0}
.jr-dl-things{margin:8px 0 0;padding-left:18px;font-size:var(--fs-s)}
.jr-dl-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:12px 0 0;padding-top:8px;border-top:1px dashed var(--line);color:var(--muted);font-size:var(--fs-xs)}
.jr-dl-foot a{display:inline-flex;align-items:center;gap:4px;color:var(--dl);font-weight:600;text-decoration:none;white-space:nowrap}
.jr-dl-foot a:hover{text-decoration:underline}
.jr-notes-switch{display:inline-flex;align-items:center;gap:7px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.jr-notes{max-width:68ch;margin:14px 0 4px;padding:10px 14px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink2);font-size:var(--fs-s);line-height:1.5}
.jr-notes>b{display:block;margin-bottom:6px;color:var(--muted);font-size:var(--fs-xs);font-weight:600}
.jr-notes ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.jr-notes li{display:grid;grid-template-columns:52px minmax(0,1fr);gap:8px;align-items:baseline}
.jr-notes li>span{color:var(--muted);font-size:var(--fs-xs)}
.jr-notes li p{margin:0;overflow-wrap:anywhere}
.jr-hist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.jr-hday{padding:12px 10px 4px;color:var(--faint);font:600 var(--fs-xs) var(--font);letter-spacing:.06em;text-transform:uppercase}
.jr-sit{display:grid;grid-template-columns:8px minmax(0,1fr) auto;gap:2px 9px;align-items:baseline;padding:8px 8px 8px 10px;border-radius:var(--r-m)}
.jr-sit:hover{background:var(--hover)}
.jr-sit.cur{background:var(--accent-soft)}
.jr-sit>i{width:8px;height:8px;border-radius:var(--r-2xs);transform:translateY(1px)}
.jr-sit>b{font-size:12.5px;font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.jr-d{color:var(--muted);font-size:var(--fs-xs);font-variant-numeric:tabular-nums}
.jr-d.up{color:var(--ok-ink)}
.jr-who{grid-column:2/4;color:var(--muted);font-size:var(--fs-xs)}
.jr-vlink{padding:0;border:0;background:none;color:inherit;font:inherit;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:2px;cursor:pointer}
.jr-acts{grid-column:2/4;display:flex;align-items:center;gap:12px;margin-top:3px;font-size:var(--fs-s)}
.jr-acts a,.jr-link{padding:0;border:0;background:none;color:var(--accent-ink);font:500 var(--fs-s) var(--font);text-decoration:none;white-space:nowrap;cursor:pointer}
.jr-acts a:hover,.jr-link:hover{text-decoration:underline}
.jr-vers{grid-column:2/4;list-style:none;margin:6px 0 2px;padding:0;display:flex;flex-direction:column;gap:4px}
.jr-vers li{display:flex;align-items:center;gap:10px;color:var(--ink2);font-size:var(--fs-xs);font-variant-numeric:tabular-nums}
.jr-vers .jr-acts{margin:0}
.jr-day{min-width:0;display:flex;flex-direction:column;gap:12px;padding-top:4px}
.jr-text{max-width:68ch;font-size:15.5px;line-height:1.7;color:var(--ink)}
.jr-text h1:first-child{display:none}
.jr-text h2{margin:2.2em 0 .5em;font:400 26px/1.2 var(--display);letter-spacing:-.005em;color:var(--ink);scroll-margin-top:16px}
.jr-text>h2:first-child,.jr-text h1:first-child+h2{margin-top:.6em}
.jr-end{display:flex;flex-direction:column;gap:12px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
.jr-meta,.jr-hint{margin:0;color:var(--muted);font-size:var(--fs-s)}
.jr-note{padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-s)}
${RESTRICTED_CSS}
.jr-area{display:flex;flex-direction:column;gap:8px;max-width:68ch;padding:12px 16px;border-left:3px solid var(--bad-line);border-radius:0 var(--r-m) var(--r-m) 0;background:var(--bad-bg)}
.jr-area-tag{display:inline-flex;align-items:center;gap:6px;margin:0;color:var(--bad-ink);font:650 var(--fs-xs)/1 var(--font);letter-spacing:.06em;text-transform:uppercase}
.jr-diff{margin:0;padding:12px;border-radius:var(--r-m);background:var(--sunken);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.jr-edit summary{list-style:none;display:inline-flex;gap:6px;cursor:pointer}
.jr-edit summary::-webkit-details-marker{display:none}
.jr-edit form{display:flex;flex-direction:column;gap:10px;margin-top:10px}
.jr-edit textarea{width:100%;min-height:320px;font:var(--fs-m)/1.55 var(--mono);resize:vertical}
.jr-edit-acts{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
@media (max-width:1100px){.jr-body{grid-template-columns:220px minmax(0,1fr);gap:32px}}
@media (max-width:700px){
.jr{gap:16px}
.jr .pacts .btn,.jr-pl-head .btn{height:44px;min-width:44px;font-size:var(--fs-m)}
.jr-pick{order:8}.jr-notes-switch{order:9}
.jr-pick .pop{width:auto}
.jr-pl-head{flex-wrap:wrap}
.jr-ribwrap{overflow-x:auto;margin:0 -16px;padding:0 16px;scrollbar-width:none;-webkit-mask:linear-gradient(90deg,transparent,var(--ink) 16px,var(--ink) calc(100% - 16px),transparent);mask:linear-gradient(90deg,transparent,var(--ink) 16px,var(--ink) calc(100% - 16px),transparent)}
.jr-ribbon{grid-template-columns:repeat(31,26px);width:max-content;gap:3px}
.jr-ribbon a{height:76px;font-size:var(--fs-s)}
.jr-body{grid-template-columns:minmax(0,1fr);gap:0;border-top:0;padding-top:0}
.jr-side{position:static;max-height:none;margin-top:12px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-l)}
.jr-tabs button{height:44px}
.jr-pane,.jr-foot{display:none}
.jr-side.open .jr-pane{display:block;max-height:60vh;padding-bottom:10px}
.jr-text{font-size:16px}
.jr-legend,.jr-ol small,.jr-who,.jr-d,.jr-vers li,.jr-area-tag{font-size:var(--fs-s)}
.jr-dl-head{min-height:52px;flex-wrap:wrap;row-gap:6px}.jr-dl-t{flex-basis:calc(100% - 110px)}.jr-dl-t span{white-space:normal}.jr-dl-chev{order:1}.jr-dl-need,.jr-dl-only{order:2}.jr-dl-t+.jr-dl-need,.jr-dl-t+.jr-dl-only{margin-left:34px}.jr-dl-body{padding-left:16px}.jr-dl-foot a{min-height:44px}
.jr-acts a,.jr-link{display:inline-flex;align-items:center;min-height:44px}.jr-area .link{display:inline-flex;align-items:center;min-height:44px}
}
`;
