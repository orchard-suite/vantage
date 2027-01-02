/**
 * The page of a request for someone who reads its public view alone
 * (VAN-3155 points 11 and 12), and of a roadmap item for a stakeholder of
 * its space (point 13), and what a request's page adds for whoever
 * reads it whole: who a note is for, and what its asker may change. The
 * public page is drawn from public-view.ts and the request's public
 * stream, so it holds no word its team kept to itself.
 */
import type { AppContext } from '../context.ts';
import { nearDay } from '../day.ts';
import type { Principal } from '../auth/principal.ts';
import { inOwnSpace } from '../workspace-by-id.ts';
import { askerActs } from '../tracking/asker-join.ts';
import { ratingOwed } from '../tracking/rating.ts';
import { askersOf, isAsker } from '../tracking/asker-shape.ts';
import { notesAsAsker, ownsAsk, type Found } from '../tracking/access.ts';
import { embedsFrom, fileView, type FileLookup } from './item-files.ts';
import { asksNote, type MoveOption } from '../tracking/gate.ts';
import { filesOf } from '../tracking/item-pages.ts';
import { people } from '../tracking/item-turn.ts';
import { publicBody } from '../tracking/audience.ts';
import { bodyOf } from '../tracking/read.ts';
import { logOf, publicActors, publicView, readerOfPublic, type BecameWork, type PublicView } from '../tracking/public-view.ts';
import type { AskCard } from '../tracking/questions.ts';
import { isOpen, typeNamed } from '../tracking/request-types.ts';
import type { Horizon } from '../tracking/horizon.ts';
import { isRequest } from '../tracking/risk.ts';
import type { JobForAsker } from '../jobs/answers.ts';
import { helpToSend } from '../tracking/request-answers.ts';
import type { HelpPage } from '../tracking/help-pages.ts';
import type { ItemState, LabelValue } from '../tracking/state.ts';
import { publicCard } from '../desk/public-stage.ts';
import { linksFor } from '../text/links.ts';
import { bodyHtml, keysOf } from './decisions-page.ts';
import type { Prose } from './desk-stage-model.ts';
import { itemHref } from './item-href.ts';
import { itemNotesModel, publicTalkOf, type ItemTalk } from './item-notes.ts';
import { foldTimeline, type RawEvent } from './item-timeline.ts';
import type { NotesModel } from './notes-model.ts';
import { lastVisit } from './recent.ts';
import type { ItemModel } from './item-model.ts';

/** What the asker of a request may change on it: its title, its words, who reads it, and that it repeats another. */
export interface OwnRequest {
  readonly key: string;
  readonly api: string;
  readonly title: string;
  readonly words: string;
  /** Whether everyone who may file in the space reads it, where its type lets them. */
  readonly open?: boolean;
  /** The state it goes to as a duplicate, while its asker may still say so. */
  readonly duplicate?: string;
}

/** Who asked for a request, and what its reader may do about it (VAN-3155 point 3). */
export interface Asking {
  readonly api: string;
  readonly count: number;
  /** The reader is one of them. */
  readonly mine: boolean;
  /** Their names, the first one first, for a reader of the whole request; the public view gives the count alone. */
  readonly who?: readonly string[];
  /** The reader may ask for it too, and may add a person who does. */
  readonly join: boolean;
  readonly add: boolean;
  /** The reader said it is solved on a desk that asks how it went, and has not said. */
  readonly rate?: true;
}

/** What the page of a request says of its notes and offers its asker, beside the item it draws whole. */
export interface RequestSide {
  readonly asking: Asking;
  readonly own?: OwnRequest;
  /** The space's help pages, for its team to answer with: the ones that fit first, then the rest in their order. */
  readonly help?: { readonly fits: readonly HelpPage[]; readonly rest: readonly HelpPage[] };
  /** Its team may send it on to the space it belongs in, while it is open (VAN-3155 point 6). */
  readonly sendOn?: true;
  /** The jobs that do what it asks, as they stand for its asker, for its team. */
  readonly jobs?: readonly JobForAsker[];
}

export interface PublicWork {
  readonly state: string;
  readonly cls: ItemState['class'];
  readonly title?: string;
  readonly key?: string;
  readonly href?: string;
}

/** A move its asker may make, as a button. */
export interface PublicMove {
  readonly to: string;
  readonly label: string;
  /** The move takes a note that says why. */
  readonly note: boolean;
}

export interface PublicItemModel {
  readonly key: string;
  readonly api: string;
  readonly title: string;
  readonly state: string;
  readonly cls: ItemState['class'];
  readonly since: string;
  readonly filed: string;
  /** On a request: who asked, and what the reader may do about it. */
  readonly asking?: Asking;
  /** Who filed it for its first asker, said to that asker alone. */
  readonly filedBy?: string;
  readonly open: boolean;
  readonly type?: string;
  readonly labels: readonly { readonly title: string; readonly value: string }[];
  readonly owner: string | null;
  readonly holders: readonly string[];
  readonly watching: boolean;
  readonly body: Prose | null;
  readonly line?: { readonly ref: string; readonly quote: string };
  /** Whom it waits on for approval, in a sentence, and by name. */
  readonly approval?: { readonly says: string; readonly waits: readonly string[]; readonly approved: readonly string[] };
  readonly became: readonly PublicWork[];
  readonly repeats?: PublicWork;
  /** On a roadmap item: how many people asked for it, and when its team means to do it. */
  readonly plan?: { readonly asked: number; readonly horizon?: Horizon };
  readonly card?: AskCard;
  readonly moves: readonly PublicMove[];
  readonly files: ItemModel['files'];
  /** What was said on it, by where it stands, and its history. */
  readonly notes: NotesModel;
  readonly own?: OwnRequest;
}

const words = (v: LabelValue): string => (Array.isArray(v) ? v.join(', ') : String(v));

const workOf = (w: BecameWork): PublicWork => ({ state: w.state, cls: w.class, ...(w.title ? { title: w.title } : {}), ...(w.key ? { key: w.key, ...(w.workspace ? { href: itemHref(w.workspace, w.key) } : {}) } : {}) });

const apiOf = (key: string): string => `/api/v1/items/${encodeURIComponent(key)}`;

const duplicateOf = (moves: readonly MoveOption[]): string | undefined => moves.find((m) => m.needs.includes('link:duplicates'))?.to;

/** What the asker of a request may change, from the moves open to them and the words as they read them. */
async function ownOf(ctx: AppContext, f: Found, moves: readonly MoveOption[], body: string): Promise<OwnRequest> {
  const def = f.kind.definition;
  const to = duplicateOf(moves);
  return {
    key: f.item.key,
    api: apiOf(f.item.key),
    title: f.item.title,
    words: body,
    ...(typeNamed(def, f.item.labels['type'])?.open && !(await inOwnSpace(ctx.db, f.item.workspaceId)) ? { open: isOpen(def, f.item) } : {}),
    ...(to ? { duplicate: to } : {}),
  };
}

/** Whether a closed request's page asks its reader how it went. */
const rateOf = async (ctx: AppContext, p: Principal, f: Found): Promise<Pick<Asking, 'rate'>> => (f.item.class === 'done' && isAsker(f.item, p.userId) && (await ratingOwed(ctx.db, f.item.id, p.userId)) ? { rate: true } : {});

/** What a request's page adds for a reader of the whole of it; none on any other kind. */
export async function requestSide(ctx: AppContext, p: Principal, f: Found, moves: readonly MoveOption[], jobs: readonly JobForAsker[]): Promise<RequestSide | undefined> {
  if (!isRequest(f.kind.definition)) return undefined;
  const mine = notesAsAsker(f);
  const askers = askersOf(f.item);
  const [names, acts, owed, help] = await Promise.all([people(ctx, askers), askerActs(ctx, p, f), rateOf(ctx, p, f), mine ? undefined : helpToSend(ctx, p, f)]);
  const asking: Asking = { api: apiOf(f.item.key), count: askers.length, mine, who: askers.map((a) => names.get(a) ?? 'a person'), ...acts, ...owed };
  const sendOn = f.caller.role === 'author' && !f.locked && !f.managed && !f.bundled && f.item.class !== 'done' && f.item.class !== 'parked';
  return { asking, ...(sendOn ? { sendOn: true as const } : {}), ...(help ? { help } : {}), ...(jobs.length ? { jobs } : {}), ...(ownsAsk(f) ? { own: await ownOf(ctx, f, moves, await bodyOf(ctx, f.item)) } : {}) };
}

/** What was said and done on a request as the public reads it, from its public stream. */
async function publicTalk(ctx: AppContext, p: Principal, f: Found, stream: Awaited<ReturnType<typeof logOf>>): Promise<ItemTalk> {
  const who = await publicActors(ctx, f.item, stream.events, readerOfPublic(f));
  const events = stream.events.map((e): RawEvent => {
    const actor = who(e);
    return { at: e.at, position: e.position, data: e.data, ...(actor ? { actor } : {}), ...(e.agent ? { agent: 'An agent' } : {}) };
  });
  return publicTalkOf(ctx, p, f, stream, foldTimeline(events, new Map(), new Map()));
}

/** The page of an item for a reader of its public view. */
export async function publicItem(ctx: AppContext, p: Principal, f: Found): Promise<PublicItemModel> {
  const stream = await logOf(ctx, f);
  const [v, files, acts, owed] = await Promise.all([publicView(ctx, p, f, stream), filesOf(ctx, f), askerActs(ctx, p, f), rateOf(ctx, p, f)]);
  const [talk, since, me] = await Promise.all([publicTalk(ctx, p, f, stream), lastVisit(ctx, p.userId, 'item', f.item.id), people(ctx, [p.userId])]);
  const keys = await linksFor(ctx, p, [...keysOf(v.body), ...talk.keys]);
  const states = new Map(f.kind.definition.states.map((s) => [s.id, s.text ?? s.id]));
  const attached = embedsFrom(v.key, files);
  const card = publicCard(p, f, v.key);
  return {
    key: v.key,
    api: apiOf(v.key),
    title: v.title,
    state: v.stateText,
    cls: v.class,
    since: nearDay(v.since),
    filed: nearDay(v.filed),
    ...(v.asks === undefined ? {} : { asking: { api: apiOf(v.key), count: v.asked, mine: v.asks, ...acts, ...owed } }),
    ...(v.filedBy ? { filedBy: v.filedBy } : {}),
    open: v.open,
    ...(v.type ? { type: v.type.title } : {}),
    labels: v.labels.map((l) => ({ title: l.title, value: words(l.value) })),
    owner: v.owner,
    holders: v.holders,
    watching: v.watching,
    body: v.body ? { html: bodyHtml(v.asks !== undefined ? 'request' : 'item', v.body, keys, attached) } : null,
    ...(v.line ? { line: v.line } : {}),
    ...(v.approval ? { approval: v.approval } : {}),
    became: v.became.map(workOf),
    ...(v.repeats ? { repeats: workOf(v.repeats) } : {}),
    ...(v.asks === undefined ? { plan: { asked: v.asked, ...(v.horizon ? { horizon: v.horizon } : {}) } } : {}),
    ...(card ? { card } : {}),
    // While a closed request asks whether it is solved, a no is its answer back.
    moves: (card?.kind === 'solved' && v.class === 'done' ? [] : v.moves.filter((m) => m.to !== duplicateOf(v.moves))).map((m) => ({ to: m.to, label: `${m.label.charAt(0).toUpperCase()}${m.label.slice(1)}`, note: asksNote(m.needs) })),
    files: files.map((x) => fileView(v.key, x)),
    notes: itemNotesModel(talk, apiOf(v.key), keys, { me: me.get(p.userId), write: v.asks ? { as: 'own' } : undefined, since, attached, states: (id) => (id === v.state ? v.stateText : states.get(id)) }),
    ...(ownsAsk(f) ? { own: await ownOf(ctx, f, v.moves, publicBody(await bodyOf(ctx, f.item))) } : {}),
  };
}
