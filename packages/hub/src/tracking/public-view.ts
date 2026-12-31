/**
 * The public view of a request (VAN-3155 point 12): what its asker, a
 * person it asks, a watcher, and while it is open everyone who may file in
 * its space read of it. A roadmap item has one too, which its space's
 * stakeholders read (point 13). It is built from a list of what is shown, never by
 * taking things away, so whatever an item gains is hidden until it is
 * listed here. Every way out that a public reader has draws from this file
 * and from public-log.ts, and from nothing else of the item.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { inService } from '../in-service.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { findReadableById, notesAsAsker, publicWhere, reachOf, visibleWhere, type Found } from './access.ts';
import { ASKED_COUNT, filedByName } from './asker-read.ts';
import { askerCalled, isAsker } from './asker-shape.ts';
import { citedOn } from './align-read.ts';
import { approvalOf, approvalSays } from './approval-read.ts';
import { publicBody } from './audience.ts';
import type { Horizon } from './horizon.ts';
import { horizonSql } from './item-facts.ts';
import { membersOf, openMoves, type MoveOption } from './gate.ts';
import { bodyOf, people } from './item-turn.ts';
import { kindById, stateOf, type KindDef } from './kinds.ts';
import { askingOf, publicLog, shownLabels, askedOfPublic, asWritten, type PublicEvent, type PublicLog, type PublicReader } from './public-log.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import { cardOf as questionCard, type QuestionCard } from './questions.ts';
import { waitsOnWork } from './request-work.ts';
import { isOpen, typeNamed, typeTitle } from './request-types.ts';
import { isRequest } from './risk.ts';
import { runItems } from './run-work.ts';
import type { ItemState, LabelValue } from './state.ts';
import { isTicketTarget, parseTicket, ticketClass, ticketState } from './tickets.ts';
import { leastOf, STAGE_WORDS, stageOf, type WorkStage } from './work-behind.ts';

/** A piece of the work a request became: its state, its title unless its space is restricted, and its key where the reader may open it. */
export interface BecameWork {
  readonly state: string;
  readonly class: ItemState['class'];
  readonly title?: string;
  readonly key?: string;
  /** The space it is read in, for its link. */
  readonly workspace?: string;
}

export interface ShownLabel {
  readonly name: string;
  readonly title: string;
  readonly value: LabelValue;
}

/** A question the reader may see: open, as its card, and whether it waits on the reader. */
export interface PublicQuestion extends Pick<QuestionCard, 'id' | 'header' | 'why' | 'text' | 'choices' | 'multi' | 'fields'> {
  readonly yours: boolean;
}

export interface PublicView {
  /** It is the public view; a reader of the whole item gets another shape. */
  readonly public: true;
  readonly key: string;
  readonly kind: string;
  readonly kindName: string;
  readonly workspace: string;
  readonly title: string;
  readonly state: string;
  readonly stateText: string;
  readonly class: ItemState['class'];
  readonly since: string;
  readonly filed: string;
  /** The reader asked for it first, so its words are theirs to change. */
  readonly yours: boolean;
  /** How many people asked for it: a request's own askers, or on a roadmap item those of the requests it came from. Whose they are is not told. */
  readonly asked: number;
  /** On a request: the reader is one of them. */
  readonly asks?: boolean;
  /** Who filed it for its first asker, for that asker alone. */
  readonly filedBy?: string;
  /** Everyone who may file in the space reads this view. */
  readonly open: boolean;
  readonly type?: { readonly name: string; readonly title: string };
  readonly labels: readonly ShownLabel[];
  readonly owner: string | null;
  readonly holders: readonly string[];
  readonly watching: boolean;
  readonly body: string;
  /** The line it was declined against, quoted from its record. */
  readonly line?: { readonly ref: string; readonly quote: string };
  /** Whom it waits on for approval before the team may accept it (VAN-3155 point 8), and in words what that wait needs. */
  readonly approval?: { readonly waits: readonly string[]; readonly approved: readonly string[]; readonly says: string };
  readonly became: readonly BecameWork[];
  /** The request it repeats, once it is marked a duplicate. */
  readonly repeats?: BecameWork;
  /** On a roadmap item: when its team means to do it, where it is placed. */
  readonly horizon?: Horizon;
  readonly questions: readonly PublicQuestion[];
  readonly moves: readonly MoveOption[];
  readonly counts: { readonly notes: number; readonly files: number; readonly events: number };
  /** The newest event of the public view: a team's own work never moves it. */
  readonly version: number;
}

/** The fields of the public view a read may name, its body apart. */
export const PUBLIC_FIELDS = ['public', 'key', 'kind', 'kindName', 'workspace', 'title', 'state', 'stateText', 'class', 'since', 'filed', 'yours', 'asked', 'asks', 'filedBy', 'open', 'type', 'labels', 'owner', 'holders', 'watching', 'line', 'approval', 'became', 'repeats', 'horizon', 'questions', 'moves', 'counts', 'version'] as const satisfies readonly (keyof PublicView)[];

export const readerOfPublic = (f: Found): PublicReader => ({ userId: f.caller.userId, teamIds: f.caller.teamIds });

/** The public stream of the item a reader found. */
export const logOf = (ctx: AppContext, f: Found): Promise<PublicLog> => publicLog(ctx.db, f.item, readerOfPublic(f));

/** Who made each event, as a public reader reads it: an asker is named only to themselves. */
export async function publicActors(ctx: AppContext, item: Pick<ItemState, 'askerId' | 'askers' | 'kindId'>, events: readonly PublicEvent[], r: PublicReader): Promise<(e: PublicEvent) => string | null> {
  const [names, kind] = await Promise.all([people(ctx, events.map((e) => e.actorId)), kindById(ctx.db, item.kindId)]);
  const asking = kind ? askingOf(kind.definition, item) : item;
  return (e) => publicActor(e, asking, names, r);
}

/** Who made one event, as a public reader reads it, from the names already read. */
export const publicActor = (e: PublicEvent, asking: Pick<ItemState, 'askerId' | 'askers'>, names: ReadonlyMap<string, string>, r: PublicReader): string | null => (e.actorId === null ? (e.name ?? null) : (e.actorId !== r.userId && askerCalled(asking, e.actorId)) || (names.get(e.actorId) ?? e.name ?? 'a person'));

/** The notes of a public stream: the events whose words are a note, and still stand. */
export const publicNotes = (log: PublicLog): PublicEvent[] => log.events.filter((e) => e.data.type === 'noted' || (e.data.type === 'moved' && e.data.note !== undefined));

/** Pieces of work as the public reads them, in the order given. */
async function pieces(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<{ readonly id: string; readonly stage: WorkStage; readonly work: BecameWork }[]> {
  if (!ids.length) return [];
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  // A piece the reader reads in public, as a stakeholder reads the roadmap, is one they open too.
  const pub = publicWhere(reach, 3 + vis.params.length, true);
  const rows = await ctx.db.query<{ id: string; key: string; title: string; class: ItemState['class']; planned: boolean; slug: string; hidden: boolean; seen: boolean }>(
    `select i.id, i.key, i.title, i.class, i.plan_id is not null as planned, w.slug, (w.level = 'restricted' or w.kind = 'personal' or not ${inService('i.workspace_id')}) as hidden, (${vis.sql} or ${pub.sql}) as seen
       from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[]) order by i.created_at, i.key`,
    [p.orgId, [...ids], ...vis.params, ...pub.params],
  );
  return rows.map((r) => {
    const stage = stageOf(r.class, r.planned);
    // In a restricted space, or a person's own, the work shows its state alone (VAN-3155 point 12).
    return { id: r.id, stage, work: { state: STAGE_WORDS[stage], class: r.class, ...(r.hidden ? {} : { title: r.title, ...(r.seen ? { key: r.key, workspace: r.slug } : {}) }) } };
  });
}

interface Became {
  readonly stage?: WorkStage;
  readonly work: BecameWork;
}

/** The work each request became or joined, by the request's id: the items its proof names or that came from it, the tickets its proof names, and the run of the action that fulfils it. Read together, so a list of requests costs what one does. */
export async function becameFor(ctx: AppContext, p: Principal, items: readonly ItemState[]): Promise<Map<string, readonly Became[]>> {
  if (!items.length) return new Map();
  const from = await ctx.db.query<{ id: string; target: string }>("select item_id as id, target from item_links where rel = 'came-from' and target = any($1::text[])", [items.map((i) => i.id)]);
  const ids = new Map(items.map((i) => [i.id, new Set([...i.links.filter((l) => l.rel === 'proof').map((l) => l.target), ...from.filter((r) => r.target === i.id).map((r) => r.id)])]));
  const read = await pieces(ctx, p, [...new Set([...ids.values()].flatMap((x) => [...x]))]);
  return new Map(
    await Promise.all(
      items.map(async (item): Promise<readonly [string, readonly Became[]]> => {
        const named = ids.get(item.id)!;
        const tickets = await Promise.all(
          [...named].filter(isTicketTarget).map(async (target) => {
            const t = await ticketState(ctx.db, item.id, 'proof', target);
            const cls = ticketClass(t.state);
            const stage = stageOf(cls, false);
            return { stage, work: { state: t.status ?? STAGE_WORDS[stage], class: cls, title: parseTicket(target)?.key ?? 'A ticket' } };
          }),
        );
        // The run of the action that fulfils it (VAN-3163), by its title and where it stands: its page is the team's.
        const runs = (await runItems(ctx.db, item)).map((r) => ({ work: { state: r.run.says, class: r.class, title: r.run.title } }));
        return [item.id, [...read.filter((x) => named.has(x.id)), ...tickets, ...runs]];
      }),
    ),
  );
}

/** A state in the words a public reader is shown. A request that waits on its work reads where that work stands (VAN-3211). */
export function publicState(def: KindDef, state: string, became: readonly Became[]): string {
  const stages = became.flatMap((b) => b.stage ?? []);
  const least = waitsOnWork(def, state) && stages.length ? leastOf(stages) : undefined;
  return least && least !== 'dropped' ? STAGE_WORDS[least] : (stateOf(def, state)?.text ?? state);
}

/** How many people asked for each item, each person once; an item nobody asked for is left out. */
export async function askersFor(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; n: number }>(`select i.id, ${ASKED_COUNT} as n from items i where i.id = any($1::text[])`, [[...ids]]);
  return new Map(rows.flatMap((r) => (r.n ? [[r.id, r.n] as const] : [])));
}

/** When a roadmap item is meant to be done, by where it is placed. */
const placedIn = async (db: Db, id: string): Promise<Horizon | undefined> => (await maybe<{ horizon: Horizon | null }>(db, `select ${horizonSql('i')} as horizon from items i where i.id = $1`, [id]))?.horizon ?? undefined;

/** The label of the move between two states: `decline`, `duplicate`. */
const moveNamed = (def: KindDef, from: string, to: string): string | undefined => def.moves.find((m) => m.from === from && m.to === to)?.label;

/** What a public reader of an item is shown: all of it, and all there is. */
export async function publicView(ctx: AppContext, p: Principal, f: Found, log?: PublicLog): Promise<PublicView> {
  const { item, kind } = f;
  const def = kind.definition;
  const reader = readerOfPublic(f);
  const stream = log ?? (await logOf(ctx, f));
  // What an asker is told of (the work it became, a repeat, whose it is) is a request's; a roadmap item says when, and how many asked.
  const request = isRequest(def);
  const asking = askingOf(def, item);
  const repeats = request ? item.links.filter((l) => l.rel === 'duplicates').map((l) => l.target) : [];
  const [space, members, owners, holders, body, became, first, line, horizon, asked, approval] = await Promise.all([
    workspaceById(ctx.db, item.workspaceId),
    membersOf(ctx.db, item.orgId, def),
    ownerLabels(ctx.db, [item.owner]),
    people(ctx, item.holders),
    bodyOf(ctx, item),
    request ? becameFor(ctx, p, [item]).then((m) => m.get(item.id) ?? []) : [],
    pieces(ctx, p, repeats),
    item.enteredFrom && moveNamed(def, item.enteredFrom, item.state) === 'decline' ? citedOn(ctx.db, item.id) : undefined,
    request ? undefined : placedIn(ctx.db, item.id),
    askersFor(ctx.db, [item.id]),
    request ? approvalOf(ctx.db, def, item) : undefined,
  ]);
  const type = typeNamed(def, item.labels['type']);
  const labels = shownLabels(def, item.labels);
  const again = first[0];
  const filedBy = asking.askerId === reader.userId ? await filedByName(ctx, item.id) : undefined;
  const says = approvalSays(approval);
  return {
    public: true,
    key: item.key,
    kind: kind.address,
    kindName: kind.name,
    workspace: space?.slug ?? '',
    title: item.title,
    state: item.state,
    stateText: publicState(def, item.state, became),
    class: item.class,
    since: dayOf(item.stateSince),
    filed: dayOf(stream.events.find((e) => e.data.type === 'created')?.at ?? item.createdAt),
    yours: asking.askerId === reader.userId,
    asked: asked.get(item.id) ?? 0,
    ...(request ? { asks: isAsker(asking, reader.userId) } : {}),
    ...(filedBy ? { filedBy } : {}),
    open: isOpen(def, item),
    ...(type ? { type: { name: type.name, title: typeTitle(type) } } : {}),
    labels: def.labels.flatMap((l) => (l.name !== 'type' && labels[l.name] !== undefined ? [{ name: l.name, title: l.title ?? l.name, value: labels[l.name]! }] : [])),
    owner: item.owner ? (owners.get(ownerKey(item.owner)) ?? null) : null,
    holders: item.holders.map((h) => holders.get(h) ?? 'a person'),
    watching: item.watchers.includes(reader.userId),
    body: publicBody(body),
    ...(line ? { line: { ref: line.ref, quote: line.quote } } : {}),
    ...(says ? { approval: { waits: approval!.waits.filter((w) => !w.blocked).map((w) => w.name), approved: approval!.approved, says } } : {}),
    became: became.map((b) => b.work),
    // A repeated request is one the reader opens, or one named by its state alone.
    ...(again ? { repeats: (await readsRequest(ctx, p, again.id)) ?? { state: again.work.state, class: again.work.class } } : {}),
    ...(horizon ? { horizon } : {}),
    questions: item.questions.flatMap((q) => {
      if (!askedOfPublic(q, asking, reader)) return [];
      const c = questionCard({ id: q.id, text: q.text, ...asWritten(q) });
      return [{ id: c.id, header: c.header, text: c.text, ...(c.why ? { why: c.why } : {}), choices: c.choices, multi: c.multi, ...(c.fields ? { fields: c.fields } : {}), yours: q.to.some((o) => (o.kind === 'user' ? o.id === reader.userId : reader.teamIds.includes(o.id))) }];
    }),
    moves: request ? openMoves(def, item, f.caller, members) : [],
    counts: { notes: publicNotes(stream).length, files: stream.files.size, events: stream.events.length },
    version: stream.events[stream.events.length - 1]?.position ?? 0,
  };
}

/** A request the reader may read, whole or in public, as a link names it. */
async function readsRequest(ctx: AppContext, p: Principal, id: string): Promise<BecameWork | undefined> {
  const f = await findReadableById(ctx, p, id).catch(() => undefined);
  if (!f) return undefined;
  const slug = (await workspaceById(ctx.db, f.item.workspaceId))?.slug;
  return { state: stateOf(f.kind.definition, f.item.state)?.text ?? f.item.state, class: f.item.class, title: f.item.title, key: f.item.key, ...(slug ? { workspace: slug } : {}) };
}
