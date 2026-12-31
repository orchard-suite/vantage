/**
 * Everything a person asked for, in every space (VAN-3155 point 14): the
 * requests they filed or joined, open first, then newest first, and the
 * drafts they have not sent. One read: the Inbox, the home of a person who
 * writes in no space, an agent's `@me`, and Sprout all draw it. A row is
 * built from the request's public view (point 12) and from nothing else,
 * even where the reader opens the space whole, so a list of what someone
 * asked never says what the team keeps to itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, nearDay } from '../day.ts';
import { publicCard } from '../desk/public-stage.ts';
import { excerptOf } from '../desk/stage.ts';
import { itemHref } from '../web/item-href.ts';
import { isAsker } from './asker-shape.ts';
import { people } from './item-turn.ts';
import { kindById, type KindRow } from './kinds.ts';
import { noteText } from './note-sql.ts';
import { askedOfPublic, askingOf, publicLogs, type PublicReader } from './public-log.ts';
import { askersFor, becameFor, publicActor, publicNotes, publicState } from './public-view.ts';
import { asks, type AskCard } from './questions.ts';
import { find, type Row } from './read.ts';
import { draftsOf, sentDrafts, type RequestDraft } from './request-drafts.ts';
import { placesToAsk, type AskPlace } from './request-door.ts';
import type { ItemState } from './state.ts';
import { statesByIds } from './store.ts';
import type { FindQuery } from './where.ts';

/** How many requests one page of the list holds. */
export const ASKED_PAGE = 20;
const PAGES_MOST = 1000;

/** The latest note everyone who reads the request may read. */
export interface AskedNote {
  readonly text: string;
  /** Who wrote it; `You` for the reader. */
  readonly by: string;
  readonly at: string;
}

/** One request, as its public view says it. */
export interface AskedRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly cls: ItemState['class'];
  readonly state: string;
  /** The space it was asked of, by name. */
  readonly space: string;
  /** The day it was filed. */
  readonly filed: string;
  /** Someone else filed it, and the reader asked for it too. */
  readonly joined?: true;
  /** How many people asked for it, when it is more than one. */
  readonly asked?: number;
  readonly note?: AskedNote;
  /** The question that waits on the reader, answered in place. */
  readonly card?: AskCard;
  /** A question waits on someone else. */
  readonly waits?: true;
}

/** A draft that was sent, and the request it became. */
export interface SentRow extends Pick<AskedRow, 'key' | 'title' | 'href' | 'cls' | 'state' | 'space'> {
  readonly id: string;
  readonly sent: string;
}

export interface Asked {
  /** One page of the requests, open first, and how many there are in all. */
  readonly rows: readonly AskedRow[];
  readonly open: number;
  readonly closed: number;
  readonly page: number;
  readonly pages: number;
  readonly drafts: readonly RequestDraft[];
  readonly sent: readonly SentRow[];
  /** The spaces that take a request from the reader. */
  readonly places: readonly AskPlace[];
}

/** Requests the reader may read, by key, each built from its public view; one they may not read is left out. */
async function rowsOf(ctx: AppContext, p: Principal, found: readonly Row[]): Promise<Map<string, AskedRow>> {
  if (!found.length) return new Map();
  const ids = await ctx.dbRead.query<{ id: string }>('select id from items where org_id = $1 and key = any($2::text[])', [p.orgId, found.map((r) => r.key)]);
  const items = await statesByIds(ctx.dbRead, ids.map((r) => r.id));
  const kinds = new Map<string, KindRow>();
  for (const id of new Set(items.map((i) => i.kindId))) {
    const k = await kindById(ctx.dbRead, id);
    if (k) kinds.set(id, k);
  }
  const reader: PublicReader = { userId: p.userId, teamIds: p.teamIds };
  const open = items.filter((i) => i.class !== 'done' && i.class !== 'parked');
  const [logs, became, asked, spaces] = await Promise.all([
    publicLogs(ctx.dbRead, items, reader),
    becameFor(ctx, p, open),
    askersFor(ctx.dbRead, items.map((i) => i.id)),
    ctx.dbRead.query<{ slug: string; name: string }>('select slug, name from workspaces where org_id = $1 and slug = any($2::text[])', [p.orgId, [...new Set(found.map((r) => r.workspace))]]),
  ]);
  const notes = new Map(items.flatMap((i) => (logs.has(i.id) ? [[i.id, publicNotes(logs.get(i.id)!).at(-1)] as const] : [])));
  const names = await people(ctx, [...notes.values()].map((n) => n?.actorId ?? null));
  const at = new Map(found.map((r) => [r.key, r.workspace]));
  const spaceNames = new Map(spaces.map((s) => [s.slug, s.name]));
  return new Map(
    items.flatMap((item): readonly (readonly [string, AskedRow])[] => {
      const def = kinds.get(item.kindId)?.definition;
      const slug = at.get(item.key);
      if (!def || slug === undefined) return [];
      const asking = askingOf(def, item);
      const note = notes.get(item.id);
      const card = publicCard(p, { item }, item.key);
      const n = asked.get(item.id) ?? 0;
      const row: AskedRow = {
        key: item.key,
        title: item.title,
        href: itemHref(slug, item.key),
        cls: item.class,
        state: publicState(def, item.state, became.get(item.id) ?? []),
        space: spaceNames.get(slug) ?? slug,
        filed: dayOf(logs.get(item.id)?.events.find((e) => e.data.type === 'created')?.at ?? item.createdAt),
        ...(isAsker(asking, p.userId) && asking.askerId !== p.userId ? { joined: true as const } : {}),
        ...(n > 1 ? { asked: n } : {}),
        ...(note ? { note: { text: excerptOf(noteText(note.data) ?? ''), by: note.actorId === p.userId ? (note.agent ? 'Your agent' : 'You') : (publicActor(note, asking, names, reader) ?? 'The hub'), at: note.at } } : {}),
        ...(card ? { card } : item.questions.some((q) => askedOfPublic(q, asking, reader) && !asks(q, p)) ? { waits: true as const } : {}),
      };
      return [[item.key, row]];
    }),
  );
}

/** The list, one page of it. */
export async function askedBy(ctx: AppContext, p: Principal, page = 1): Promise<Asked> {
  const at = Math.min(PAGES_MOST, Math.max(1, Math.floor(page) || 1));
  const offset = (at - 1) * ASKED_PAGE;
  // Unreversed, the sort by the day filed is newest first.
  const mine: FindQuery = { bases: ['request'], asker: 'me', publicly: true, sort: { by: 'created', desc: false } };
  const [open, drafts, sent, places] = await Promise.all([
    find(ctx, p, { ...mine, classes: ['not-started', 'in-progress'], limit: ASKED_PAGE, offset }),
    draftsOf(ctx, p),
    sentDrafts(ctx, p),
    placesToAsk(ctx, p),
  ]);
  // The closed ones follow the open ones on the same pages.
  const room = ASKED_PAGE - open.rows.length;
  const [closed, became] = await Promise.all([
    find(ctx, p, { ...mine, classes: ['done', 'parked'], limit: Math.max(1, room), offset: Math.max(0, offset - open.total) }),
    sent.length ? find(ctx, p, { bases: ['request'], keys: sent.map((s) => s.key), publicly: true, limit: sent.length }) : undefined,
  ]);
  const listed = [...open.rows, ...closed.rows.slice(0, room)];
  const rows = await rowsOf(ctx, p, [...new Map([...listed, ...(became?.rows ?? [])].map((r) => [r.key, r])).values()]);
  return {
    rows: listed.flatMap((r) => rows.get(r.key) ?? []),
    open: open.total,
    closed: closed.total,
    page: at,
    pages: Math.max(1, Math.ceil((open.total + closed.total) / ASKED_PAGE)),
    drafts,
    sent: sent.flatMap((s) => {
      const r = rows.get(s.key);
      return r ? [{ id: s.id, sent: s.sent, key: r.key, title: r.title, href: r.href, cls: r.cls, state: r.state, space: r.space }] : [];
    }),
    places,
  };
}

/** How many open requests, and drafts not sent, the list holds: what a tab counts without reading it. */
export async function askedCount(ctx: AppContext, p: Principal): Promise<number> {
  const [open, drafts] = await Promise.all([find(ctx, p, { bases: ['request'], asker: 'me', publicly: true, classes: ['not-started', 'in-progress'], countBy: 'class' }), draftsOf(ctx, p)]);
  return open.total + drafts.length;
}

/** The address of one page of the whole list. */
const askedPart = (page: number): string => `@me#requests${page > 1 ? `:${page}` : ''}`;

/** The list as text, for an agent and for Sprout: each request with its state, its latest public note, and the question that waits. `most` cuts it to a section of a longer answer. */
export function askedText(a: Asked, root: string, most?: number): string {
  const rows = most === undefined ? a.rows : a.rows.slice(0, most);
  const total = a.open + a.closed;
  const row = (r: AskedRow): string[] => [
    `  ${r.key}  ${r.state}  ${r.title}  in ${r.space}  filed ${nearDay(r.filed)}${r.joined ? '  you joined it' : ''}${r.asked ? `  ${r.asked} people asked for it` : ''}  ${root}${r.href}`,
    ...(r.card ? [`    waits for your person to answer: ${r.card.text}${r.card.choices.length ? ` (${r.card.choices.map((c) => c.label).join(' / ')})` : ''}`] : []),
    ...(r.waits ? ['    a question on it waits for someone else'] : []),
    ...(r.note ? [`    latest note, ${r.note.by}, ${nearDay(dayOf(r.note.at))}: ${r.note.text}`] : []),
  ];
  const more = most === undefined ? (a.page < a.pages ? askedPart(a.page + 1) : undefined) : total > rows.length ? askedPart(1) : undefined;
  return [
    `Your requests, asked or joined, in every space: ${a.open} open, ${a.closed} closed. Open ones first, each as its public view says it:`,
    ...(rows.length ? rows.flatMap(row) : ['  none']),
    ...(more ? [`  more: vantage_read ${more}`] : []),
    ...(a.drafts.length ? [`Drafts your person has not sent (${a.drafts.length}); they send one from the list, at ${root}/inbox?tab=requests:`, ...a.drafts.slice(0, most ?? a.drafts.length).map((d) => `  ${d.title}  for ${d.space}`)] : []),
    ...(a.sent.length && most === undefined ? ['Drafts sent lately, and the request each became:', ...a.sent.map((s) => `  ${s.key}  ${s.state}  ${s.title}  in ${s.space}`)] : []),
  ].join('\n');
}
