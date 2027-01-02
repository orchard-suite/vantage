/**
 * What answers a request before it is filed (VAN-3155): the help pages of
 * its space that fit it, the jobs that already do it (jobs/answers.ts), and
 * the requests there that already ask for it, open or closed. One read, which every way in calls: the request page as
 * a person types, an agent before it files, the answer to a filing, and
 * the team's reply. It files nothing.
 *
 * A request is shown only where its reader may read it: one that is open,
 * in the words of its public view, or one of their own. A request someone
 * else keeps private is never shown, not even to the space's team, since
 * the match would tell them nothing they may tell the person who asks; and
 * a word only the team reads finds nothing.
 */
import { isAgent, type Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { jobAnswers, jobsForAsker, matchLine, type JobAnswer, type Words } from '../jobs/answers.ts';
import { itemLink, titledLink } from '../text/links.ts';
import { readsHard } from '../writing/on-write.ts';
import { titleStops } from '../writing/title.ts';
import { findReadable, type Found } from './access.ts';
import { askerActs } from './asker-join.ts';
import { askersOf, isAsker, peopleWords } from './asker-shape.ts';
import { PUBLIC_BODY } from './audience.ts';
import { closest, telling, type Said } from './closest.ts';
import { helpPages, stemsOf, type HelpPage, type SaidPage } from './help-pages.ts';
import { jobKindOf, kindById, stateOf, type KindRow } from './kinds.ts';
import { ownDesk } from './projects.ts';
import { bodyOf } from './read.ts';
import { placesToAsk, requestDoor } from './request-door.ts';
import { beforeFiling, formLines, isOpen, typeTitle } from './request-types.ts';
import { isRequest } from './risk.ts';
import { spaceMail } from './space-mail.ts';
import type { ItemState } from './state.ts';

/** The most of each a reader is shown: a few to look at, never a list to search. */
const MOST = 3;
/** The requests held against what was asked, the best by the search index first. */
const SCAN = 200;
/** The start of a long body says what it asks. */
const BODY_CHARS = 4000;

/** What someone means to ask, as far as they have written it. */
export interface Draft {
  readonly title: string;
  readonly body?: string | undefined;
}

/** A request that already asks for it. */
export interface AskedBefore {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Its state in words, and what that state means. */
  readonly state: string;
  readonly cls: ItemState['class'];
  /** How many people asked for it. */
  readonly asked: number;
  /** The reader is one of them. */
  readonly mine: boolean;
  /** Everyone who may file in the space reads it. */
  readonly open: boolean;
  /** The reader may ask for it too, in place of filing. */
  readonly join: boolean;
}

export interface Answers {
  readonly pages: readonly HelpPage[];
  readonly requests: readonly AskedBefore[];
  /** The jobs that do it, as each stands for the person who asks. */
  readonly jobs: readonly JobAnswer[];
}

/** The space a request is filed in, by the kind it is filed as. */
export interface Door {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: KindRow;
}

/** The front door an address names, for a caller who may file there; anyone else is told whom to ask. */
export async function doorAt(ctx: AppContext, p: Principal, at: string): Promise<Door> {
  const { kind } = await requestDoor(ctx, p, at);
  const ws = await maybe<{ slug: string; name: string }>(ctx.db, 'select slug, name from workspaces where id = $1', [kind.workspace_id]);
  if (!ws) throw new HttpError(404, `no space or kind of request ${at}`);
  return { id: kind.workspace_id, slug: ws.slug, name: ws.name, kind };
}

/** What answers a draft in a space, for a caller who may file there. */
export async function answersTo(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }, d: Draft): Promise<Answers> {
  const words = { title: d.title, body: d.body ?? '' };
  const [near, jobs] = await Promise.all([nearTo(ctx, p, ws, words), jobAnswers(ctx, p, ws, words)]);
  return { ...near, jobs };
}

/** The help pages and the requests close to some words. `but` leaves out the request they are of. */
async function nearTo(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }, w: Words, but?: string): Promise<Omit<Answers, 'jobs'>> {
  const [title, body] = await stemsOf(ctx.dbRead, [w.title, w.body.slice(0, BODY_CHARS)]);
  const asked = { title: title!, body: body! };
  if (!telling([...asked.title, ...asked.body]).length) return { pages: [], requests: [] };
  const [pages, requests] = await Promise.all([helpPages(ctx, p, ws), askedBefore(ctx, p, ws, asked, but)]);
  return { pages: closest(asked, pages.map((it) => ({ it, says: it.says })), MOST).map(bare), requests };
}

const bare = ({ says: _, text: _text, ...page }: SaidPage): HelpPage => page;

interface Row {
  readonly key: string;
  readonly kind_id: string;
  readonly title: string;
  readonly labels: ItemState['labels'];
  readonly asker_id: string | null;
  readonly askers: readonly string[];
  readonly named: boolean;
  readonly title_stems: string[];
  readonly body_stems: string[];
}

async function askedBefore(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }, asked: { readonly title: readonly string[]; readonly body: readonly string[] }, but: string | undefined): Promise<AskedBefore[]> {
  // Any shared word makes a candidate; how close it is, is judged on its public words alone.
  const words = [...new Set([...telling(asked.title), ...telling(asked.body)])].join(' | ');
  const rows = await ctx.dbRead.query<Row>(
    `select i.key, i.kind_id, i.title, i.labels, i.asker_id, i.askers, o.open as named,
            tsvector_to_array(to_tsvector('english', i.title)) as title_stems,
            tsvector_to_array(to_tsvector('english', coalesce((select ${PUBLIC_BODY('b.text')} from item_bodies b where b.id = i.body_id), ''))) as body_stems
       from items i join item_kinds k on k.id = i.kind_id and k.root = 'request'
       cross join lateral (select exists (select 1 from item_named n where n.item_id = i.id and n.reads = 'public' and n.subject_kind = 'filers') as open) o
      where i.org_id = $1 and i.workspace_id = $2 and i.search @@ $3::tsquery and (o.open or i.asker_id = $4 or i.askers ? $4)
      order by ts_rank(i.search, $3::tsquery) desc, i.created_at desc limit ${SCAN}`,
    [p.orgId, ws.id, words, p.userId],
  );
  const from: { readonly it: Row; readonly says: readonly Said[] }[] = rows.filter((r) => r.key !== but).map((it) => ({ it, says: [{ stems: it.title_stems, counts: 1 }, { stems: it.body_stems, counts: 0.7 }] }));
  const near = await Promise.all(closest(asked, from, MOST * 2).map((r) => shown(ctx, p, ws, r)));
  // What can still be joined comes first; one already closed follows.
  return near.flatMap((r) => r ?? []).sort((a, b) => Number(over(a)) - Number(over(b))).slice(0, MOST);
}

/** A request as its reader may read it; nothing where they may not. Each is found through the one door that says who reads a request. */
async function shown(ctx: AppContext, p: Principal, ws: { readonly slug: string }, r: Row): Promise<AskedBefore | undefined> {
  const f = await findReadable(ctx, p, r.key).catch((err: unknown) => {
    if (err instanceof HttpError && (err.status === 404 || err.status === 403 || err.status === 410)) return undefined;
    throw err;
  });
  if (!f) return undefined;
  const def = f.kind.definition;
  const mine = isAsker(f.item, p.userId);
  const open = r.named && isOpen(def, f.item);
  if (!open && !mine) return undefined;
  const { join } = p.module ? { join: false } : await askerActs(ctx, p, f);
  return { key: f.item.key, title: f.item.title, href: itemLink(ctx, ws.slug, f.item.key), state: stateOf(def, f.item.state)?.text ?? f.item.state, cls: f.item.class, asked: askersOf(f.item).length, mine, open, join };
}

/** The help pages a request's team may answer it with: the ones that fit first, then the rest; none once it is closed, or where its space names none. */
export async function helpToSend(ctx: AppContext, p: Principal, f: Found): Promise<{ readonly fits: readonly HelpPage[]; readonly rest: readonly HelpPage[] } | undefined> {
  if (f.item.class === 'done' || f.item.class === 'parked' || f.locked) return undefined;
  const ws = await maybe<{ id: string; slug: string }>(ctx.dbRead, 'select id, slug from workspaces where id = $1', [f.item.workspaceId]);
  const pages = ws ? await helpPages(ctx, p, ws) : [];
  if (!pages.length) return undefined;
  const [title, body] = await stemsOf(ctx.dbRead, [f.item.title, ((await bodyOf(ctx, f.item)) ?? '').slice(0, BODY_CHARS)]);
  const fits = closest({ title: title!, body: body! }, pages.map((it) => ({ it, says: it.says })), MOST);
  return { fits: fits.map(bare), rest: pages.filter((x) => !fits.includes(x)).map(bare) };
}

/** The writing notes a filing with these words would get, or nothing. */
export async function wouldNote(ctx: AppContext, p: Principal, d: Draft): Promise<string> {
  const stops = d.title.trim() ? await titleStops(ctx, p, d.title.trim()) : '';
  return `${stops}${await readsHard(ctx, p, '', { title: stops ? undefined : d.title, body: d.body })}`.trim();
}

const pageLine = (x: HelpPage): string => `  [${x.title}](${x.href})  ${x.address}${x.line ? `  ${x.line}` : ''}`;

const over = (r: AskedBefore): boolean => r.cls === 'done' || r.cls === 'parked';

/** One request as an agent reads it: its link, its state, and what may be done in place of filing. */
function requestLine(r: AskedBefore): string {
  const what = r.mine ? 'the person you act for asked for it already' : over(r) ? 'closed' : r.join ? `join it in place of filing: {"item": "${r.key}", "join": true}` : 'open';
  return `  ${titledLink(r.key, r.title, r.href)}  ${r.state}, ${peopleWords(r.asked)} asked; ${what}`;
}

/** The first line is the title, as a commit's is, and the rest is the body. */
export function draftOf(query: string): Draft {
  const text = query.replace(/\r\n/g, '\n').trim();
  const end = text.indexOf('\n');
  return end < 0 ? { title: text } : { title: text.slice(0, end).trim(), body: text.slice(end + 1).trim() };
}

/** What answers a draft at a front door, as an agent reads it before it files. */
export async function answersText(ctx: AppContext, p: Principal, at: string, query: string): Promise<string> {
  const d = draftOf(query);
  if (!d.title) throw badRequest('say what the request asks: its title on the first line, and its body under it');
  const door = await doorAt(ctx, p, at);
  const [a, notes] = await Promise.all([answersTo(ctx, p, door, d), wouldNote(ctx, p, d)]);
  return [
    `What answers this in ${door.name} now. Nothing was filed.`,
    ...(a.pages.length ? ['help pages:', ...a.pages.map(pageLine)] : ['help pages: none fits']),
    ...(a.jobs.length ? ['jobs that do it already, as each stands for the person you act for:', ...a.jobs.map((j) => `  ${matchLine(j, ctx.config.PUBLIC_URL)}${j.stands === 'yours' ? ' Offer them the switch in place of filing.' : ''}`)] : ['jobs that do it already: none']),
    ...(a.requests.length ? ['asked before:', ...a.requests.map(requestLine)] : ['asked before: no request like it that you may read']),
    notes || 'its words read well: a filing would get no writing notes',
    `to file it: vantage_write {"writes": [{"address": "${door.kind.address}", "text": "---\\ntitle: ...\\n${door.kind.definition.types?.length ? 'labels: { type: ... }\\n' : ''}---\\n\\n<body>"}]}`,
    ...formLines(door.kind.definition),
  ].join('\n');
}

/** Every front door open to the reader, each with the types it takes: where an agent looks when its person names no space. */
async function doorsText(ctx: AppContext, p: Principal): Promise<string> {
  const places = await placesToAsk(ctx, p);
  if (!places.length) return 'request: no space takes a request from you';
  const doors = await Promise.all(places.map(async (x) => ({ ...x, types: ((await jobKindOf(ctx.dbRead, p.orgId, { slug: x.slug }, 'request')) ?? (await ownDesk(ctx.dbRead, p.orgId, x.slug)))?.definition.types ?? [] })));
  return ['request: the spaces that take a request from you, and what each takes', ...doors.map((d) => `  request/${d.slug}  ${d.name}${d.types.length ? `: ${d.types.map(typeTitle).join(', ')}` : ''}`), beforeFiling('<space>')].join('\n');
}

/** A front door in words: what the space takes, its help pages, and how to see what answers a draft before it is filed. */
export async function doorText(ctx: AppContext, p: Principal, at: string | undefined): Promise<string> {
  if (at === undefined) return doorsText(ctx, p);
  const door = await doorAt(ctx, p, at);
  const def = door.kind.definition;
  const pages = await helpPages(ctx, p, door);
  const mail = await spaceMail(ctx, door.id);
  return [
    `request/${door.slug}: where ${door.name} takes requests, as ${door.kind.address} (${door.kind.name})`,
    ...formLines(def),
    ...(pages.length ? ['help pages:', ...pages.map(pageLine)] : ['help pages: none']),
    ...(mail ? [`by mail: ${mail}, sent from an address the hub, or its catalog, knows the sender by`] : []),
    beforeFiling(door.slug),
  ].join('\n');
}

/** What a new request's answer adds when others there are close to it, a help page fits, or a job does it already; nothing for any other item. */
export async function closeTo(ctx: AppContext, p: Principal, key: string, d: Draft): Promise<string> {
  const f = await findReadable(ctx, p, key);
  if (!isRequest(f.kind.definition)) return '';
  const ws = await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [f.item.workspaceId]);
  if (!ws) return '';
  const words = { title: d.title, body: d.body ?? '' };
  const [a, jobs] = await Promise.all([nearTo(ctx, p, { id: f.item.workspaceId, slug: ws.slug }, words, key), jobsForAsker(ctx, p, f, words.body, [])]);
  const near = [...jobs.map((j) => `a job that does it, ${matchLine(j, ctx.config.PUBLIC_URL)}`), ...a.requests.map((r) => `${titledLink(r.key, r.title, r.href)} (${r.state})`), ...a.pages.map((x) => `the help page [${x.title}](${x.href})`)];
  return near.length ? `\nclose to it already: ${near.join('; ')}. If one is the same, say this one repeats it or withdraw it${jobs.length ? '; a job that does it is turned on, never built again' : ''}` : '';
}
