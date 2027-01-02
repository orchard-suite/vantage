/**
 * The journal in the text space (VAN-3083, VAN-5002): `<workspace>/journal`
 * outlines its days with their sizes, and `<workspace>/journal/<date>`
 * reads, patches, and writes one day through the five verbs, with no verb
 * of its own. A day's version is its revision, so a read hands the writer
 * the revision a write names.
 */
import type { AppContext } from '../context.ts';
import type { Principal, Role } from '../auth/principal.ts';
import type { AccessibleWorkspace, RoleCheck } from '../authz.ts';
import type { Surface } from '../audit.ts';
import { BUDGET, countLines, headingOutline } from '@vantage/mcp';
import { HttpError, badRequest } from '../http.ts';
import { clockOf, dayOf } from '../day.ts';
import { ordinal } from '../text/ordinal.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { ownSpace } from '../areas/area.ts';
import { countNotes, dayNotes, notesText } from './notes.ts';
import { JOURNAL, countDays, dayText, dayVersion, dayVersions, isDay, journalDays, writeDay, type DayRange, type DayVersion, type DayWritten } from './store.ts';

const n = (x: number): string => x.toLocaleString('en-US');

/** Whether a workspace keeps a journal: every person's own space (their personal one and their area), and a team workspace whose owner turned one on. */
export function keepsJournal(ws: Pick<AccessibleWorkspace, 'kind' | 'settings' | 'area_of' | 'owner_user_id'>): boolean {
  return ownSpace(ws) || ws.settings['journal'] === 'on';
}

/**
 * The workspace whose journal an address names, at the role asked. A team
 * journal's writers are judged at the store's write (writers.ts, VAN-2018).
 */
export async function journalWorkspace(ctx: AppContext, p: Principal, slug: string, role: Role, o: RoleCheck = {}): Promise<AccessibleWorkspace> {
  const ws = await workspaceAt(ctx, p, slug, role, o);
  if (!keepsJournal(ws)) throw new HttpError(404, `${ws.slug} keeps no journal; the owner of a team space turns one on in its Settings`);
  return ws;
}

/** Where a day opens on the hub: the workspace's Journal tab on that day. */
export function dayLink(ctx: Pick<AppContext, 'config'>, workspace: string, day?: string): string {
  return `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(workspace)}?tab=journal${day ? `&day=${day}` : ''}`;
}

const MONTH = /^\d{4}-\d{2}$/;
const YEAR = /^\d{4}$/;

/** The days a journal part names: a year (2026), a month (2026-11), or a range (2026-11-01..2026-11-30, either end open). */
export function rangeOf(part: string | undefined): DayRange {
  if (part === undefined) return {};
  const p = part.trim();
  if (YEAR.test(p)) return { from: `${p}-01-01`, to: `${p}-12-31` };
  if (MONTH.test(p)) return { from: `${p}-01`, to: `${p}-31` };
  if (isDay(p)) return { from: p, to: p };
  const m = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(p);
  if (m && (m[1] === undefined || isDay(m[1])) && (m[2] === undefined || isDay(m[2]))) return { ...(m[1] ? { from: m[1] } : {}), ...(m[2] ? { to: m[2] } : {}) };
  throw badRequest(`a journal's part is a range of days: a year (#2026), a month (#2026-11), or from..to (#2026-11-01..2026-11-30, either end open)`);
}

/** The most days one outline lists; past it the outline names the call for the days before. */
export const OUTLINE_DAYS = 120;

const dayBefore = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** A journal's days with their sizes, newest first, a page at a time. */
export async function journalOutline(ctx: AppContext, p: Principal, slug: string, part: string | undefined): Promise<string> {
  const ws = await journalWorkspace(ctx, p, slug, 'viewer');
  const range = rangeOf(part);
  const [days, total] = await Promise.all([journalDays(ctx, ws.id, range, OUTLINE_DAYS + 1), countDays(ctx, ws.id, range)]);
  const shown = days.slice(0, OUTLINE_DAYS);
  const at = `${ws.slug}/${JOURNAL}`;
  const lines = [`${at}: ${n(total)} day${total === 1 ? '' : 's'} written${part ? ` in #${part}` : ''}, newest first; today is ${dayOf()}. Read one with vantage_read ${at}/<YYYY-MM-DD>; a day with no page reads as empty.`, `link: ${dayLink(ctx, ws.slug)}`];
  for (const d of shown) lines.push(`  ${at}/${d.day}  ${n(d.size)} bytes  revision ${d.revision}  updated ${clockOf(d.updatedAt)}`);
  if (!shown.length) lines.push('  none yet');
  if (days.length > OUTLINE_DAYS) lines.push(`${n(total - shown.length)} more days. more: vantage_outline ${at}#${range.from ?? ''}..${dayBefore(shown[shown.length - 1]!.day)}`);
  return lines.join('\n');
}

/** A day's whole text, with its revision as its version. */
export async function dayThing(ctx: AppContext, p: Principal, slug: string, day: string): Promise<{ address: string; version: string; text: string; kind: 'markdown'; link: string }> {
  const ws = await journalWorkspace(ctx, p, slug, 'viewer');
  const s = await dayText(ctx, ws, day);
  return { address: `${ws.slug}/${JOURNAL}/${day}`, version: s.revision, text: s.text, kind: 'markdown', link: dayLink(ctx, ws.slug, day) };
}

/** A day's outline: its size, revision, headings, and versions. */
export async function dayOutline(ctx: AppContext, p: Principal, slug: string, day: string): Promise<string> {
  const ws = await journalWorkspace(ctx, p, slug, 'viewer');
  const s = await dayText(ctx, ws, day);
  const address = `${ws.slug}/${JOURNAL}/${day}`;
  if (!s.head) return `${address}  revision ${s.revision}  no page yet; a vantage_write makes it`;
  const versions = (await dayVersions(ctx, ws.id, day, 1000)).length;
  const notes = await countNotes(ctx.db, ws.id, day);
  const hs = headingOutline(s.text);
  return [`${address}  revision ${s.revision}  ${n(Buffer.byteLength(s.text))} bytes, ${n(countLines(s.text))} lines, ${n(versions)} version${versions === 1 ? '' : 's'} (vantage_read ${address}#versions)`, ...(notes ? [`${n(notes)} note${notes === 1 ? '' : 's'} under it, the small facts behind the story (vantage_read ${address}#notes)`] : []), `link: ${dayLink(ctx, ws.slug, day)}`, ...(hs.length ? hs : ['no headings; read it by lines: #L1-80'])].join('\n');
}

/** One version as a line: when, who, through which agent, and what it did. */
export function versionLine(v: DayVersion): string {
  const how = v.agent ? `via ${v.agent}` : 'by hand';
  return `${v.id}  ${clockOf(v.createdAt)}  ${v.author ?? 'someone'} ${how} (${v.surface})  ${n(v.size)} bytes  revision ${v.revision}${v.message ? `  ${v.message}` : ''}`;
}

/** A day's part that is not a run of its lines: the notes under it (#notes), its versions a page at a time (#versions, #versions@30), or one old version's text (#version:<id>). */
export async function dayPart(ctx: AppContext, p: Principal, slug: string, day: string, part: string): Promise<string | undefined> {
  const list = /^versions(?:@(\d+))?$/.exec(part);
  const one = /^version:(\S+)$/.exec(part);
  if (!list && !one && part !== 'notes') return undefined;
  const ws = await journalWorkspace(ctx, p, slug, 'viewer');
  const address = `${ws.slug}/${JOURNAL}/${day}`;
  if (part === 'notes') return notesText(address, await dayNotes(ctx.db, ws.id, day));
  if (one) {
    const { version, text } = await dayVersion(ctx, ws, day, one[1]!);
    return [`${address} as of ${versionLine(version)}`, '', text].join('\n');
  }
  const skip = Number(list![1] ?? 0);
  const all = await dayVersions(ctx, ws.id, day, skip + BUDGET.listRows + 1);
  const page = all.slice(skip, skip + BUDGET.listRows);
  const lines = [`${address} versions, newest first${skip ? `, from the ${ordinal(skip + 1)}` : ''}. Read one with ${address}#version:<id>; a person rolls back on the Journal tab.`, ...page.map(versionLine)];
  if (!page.length) lines.push('none yet');
  if (all.length > skip + BUDGET.listRows) lines.push(`more: vantage_read ${address}#versions@${skip + BUDGET.listRows}`);
  return lines.join('\n');
}

/** What a journal write answers, in the words of a change. */
export interface JournalChange {
  readonly address: string;
  readonly status: 'saved' | 'created' | 'unchanged' | 'conflict';
  readonly version: string;
  readonly link: string;
  readonly message: string;
  /** The answer holds the day's whole text at this version, so its writer now holds it (VAN-3066). */
  readonly readWhole?: boolean;
}

function answer(ctx: AppContext, ws: AccessibleWorkspace, day: string, w: DayWritten, base: string | undefined, created: boolean): JournalChange {
  const address = `${ws.slug}/${JOURNAL}/${day}`;
  const link = dayLink(ctx, ws.slug, day);
  const s = w.state;
  if (w.status === 'moved') {
    const whole = s.text.length <= BUDGET.readChars;
    const head = `${address} moved since revision ${base ?? 'none'}; it is revision ${s.revision} now and nothing was saved.`;
    if (!whole) return { address, status: 'conflict', version: s.revision, link, message: `${head} Read it again (vantage_read ${address}) and write from it` };
    return { address, status: 'conflict', version: s.revision, link, readWhole: true, message: `${head} The day as it stands follows; write again from it.\n${s.text || '(the day is empty)'}` };
  }
  if (w.status === 'unchanged') return { address, status: 'unchanged', version: s.revision, link, message: `unchanged: ${address} is still revision ${s.revision}` };
  return { address, status: created ? 'created' : 'saved', version: s.revision, link, message: `saved ${address} revision ${s.revision} (${n(Buffer.byteLength(s.text))} bytes, version ${s.head!.id})` };
}

/** Writes a day's whole text, against the revision its writer read. */
export async function writeJournalDay(ctx: AppContext, p: Principal, slug: string, day: string, text: string, o: { readonly base: string | undefined; readonly surface: Surface; readonly message?: string | undefined }): Promise<JournalChange> {
  const ws = await journalWorkspace(ctx, p, slug, 'author');
  const before = await dayText(ctx, ws, day);
  const w = await writeDay(ctx, p, ws, day, text, { revision: o.base, surface: o.surface, message: o.message });
  return answer(ctx, ws, day, w, o.base, !before.head);
}

/** The text and revision a patch starts from: the day as it stands. */
export async function journalDayForPatch(ctx: AppContext, p: Principal, slug: string, day: string): Promise<{ text: string; revision: string }> {
  const ws = await journalWorkspace(ctx, p, slug, 'author');
  const s = await dayText(ctx, ws, day);
  if (!s.head) throw new HttpError(404, `${ws.slug}/${JOURNAL}/${day} has no page yet; a new day is a vantage_write`);
  return { text: s.text, revision: s.revision };
}
