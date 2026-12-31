/**
 * The public view of a request (VAN-3155 point 12): what its asker, a
 * person it asks, a watcher, and while it is open everyone who may file in
 * its space read of it. It is built from a list of what is shown, never by
 * taking things away, so whatever an item gains is hidden until it is
 * listed here. Every way out that a public reader has draws from this file
 * and from public-log.ts, and from nothing else of the item.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { inService } from '../in-service.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { findReadableById, notesAsAsker, reachOf, visibleWhere, type Found } from './access.ts';
import { filedByName } from './asker-read.ts';
import { askerCalled, askersOf, isAsker } from './asker-shape.ts';
import { citedOn } from './align-read.ts';
import { approvalOf, approvalSays } from './approval-read.ts';
import { publicBody } from './audience.ts';
import { membersOf, openMoves, type MoveOption } from './gate.ts';
import { bodyOf, people } from './item-turn.ts';
import { stateOf, type KindDef } from './kinds.ts';
import { publicLog, shownLabels, askedOfPublic, asWritten, type PublicEvent, type PublicLog, type PublicReader } from './public-log.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import { cardOf as questionCard, type QuestionCard } from './questions.ts';
import { waitsOnWork } from './request-work.ts';
import { isOpen, typeNamed, typeTitle } from './request-types.ts';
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
  /** How many people asked for it. */
  readonly askers: number;
  /** The reader is one of them. */
  readonly asks: boolean;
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
  readonly questions: readonly PublicQuestion[];
  readonly moves: readonly MoveOption[];
  readonly counts: { readonly notes: number; readonly files: number; readonly events: number };
  /** The newest event of the public view: a team's own work never moves it. */
  readonly version: number;
}

/** The fields of the public view a read may name, its body apart. */
export const PUBLIC_FIELDS = ['public', 'key', 'kind', 'kindName', 'workspace', 'title', 'state', 'stateText', 'class', 'since', 'filed', 'yours', 'askers', 'asks', 'filedBy', 'open', 'type', 'labels', 'owner', 'holders', 'watching', 'line', 'approval', 'became', 'repeats', 'questions', 'moves', 'counts', 'version'] as const satisfies readonly (keyof PublicView)[];

export const readerOfPublic = (f: Found): PublicReader => ({ userId: f.caller.userId, teamIds: f.caller.teamIds });

/** The public stream of the request a reader found. */
export const logOf = (ctx: AppContext, f: Found): Promise<PublicLog> => publicLog(ctx.db, f.item, readerOfPublic(f));

/** Who made each event, as a public reader reads it: an asker is named only to themselves. */
export async function publicActors(ctx: AppContext, item: Pick<ItemState, 'askerId' | 'askers'>, events: readonly PublicEvent[], r: PublicReader): Promise<(e: PublicEvent) => string | null> {
  const names = await people(ctx, events.map((e) => e.actorId));
  return (e) => (e.actorId === null ? (e.name ?? null) : (e.actorId !== r.userId && askerCalled(item, e.actorId)) || (names.get(e.actorId) ?? e.name ?? 'a person'));
}

/** The notes of a public stream: the events whose words are a note, and still stand. */
export const publicNotes = (log: PublicLog): PublicEvent[] => log.events.filter((e) => e.data.type === 'noted' || (e.data.type === 'moved' && e.data.note !== undefined));

/** Pieces of work as the public reads them, in the order given. */
async function pieces(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<{ readonly id: string; readonly stage: WorkStage; readonly work: BecameWork }[]> {
  if (!ids.length) return [];
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<{ id: string; key: string; title: string; class: ItemState['class']; planned: boolean; slug: string; hidden: boolean; seen: boolean }>(
    `select i.id, i.key, i.title, i.class, i.plan_id is not null as planned, w.slug, (w.level = 'restricted' or w.kind = 'personal' or not ${inService('i.workspace_id')}) as hidden, ${vis.sql} as seen
       from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[]) order by i.created_at, i.key`,
    [p.orgId, [...ids], ...vis.params],
  );
  return rows.map((r) => {
    const stage = stageOf(r.class, r.planned);
    // In a restricted space, or a person's own, the work shows its state alone (VAN-3155 point 12).
    return { id: r.id, stage, work: { state: STAGE_WORDS[stage], class: r.class, ...(r.hidden ? {} : { title: r.title, ...(r.seen ? { key: r.key, workspace: r.slug } : {}) }) } };
  });
}

/** The work a request became or joined: the items its proof names or that came from it, the tickets its proof names, and the run of the action that fulfils it. */
async function becameOf(ctx: AppContext, p: Principal, item: ItemState): Promise<{ readonly stage?: WorkStage; readonly work: BecameWork }[]> {
  const named = item.links.filter((l) => l.rel === 'proof').map((l) => l.target);
  const from = await ctx.db.query<{ id: string }>("select item_id as id from item_links where rel = 'came-from' and target = $1", [item.id]);
  const items = await pieces(ctx, p, [...new Set([...named, ...from.map((r) => r.id)])]);
  const tickets = await Promise.all(
    named.filter(isTicketTarget).map(async (target) => {
      const t = await ticketState(ctx.db, item.id, 'proof', target);
      const cls = ticketClass(t.state);
      const stage = stageOf(cls, false);
      return { stage, work: { state: t.status ?? STAGE_WORDS[stage], class: cls, title: parseTicket(target)?.key ?? 'A ticket' } };
    }),
  );
  // The run of the action that fulfils it (VAN-3163), by its title and where it stands: its page is the team's.
  const runs = (await runItems(ctx.db, item)).map((r) => ({ work: { state: r.run.says, class: r.class, title: r.run.title } }));
  return [...items, ...tickets, ...runs];
}

/** The label of the move between two states: `decline`, `duplicate`. */
const moveNamed = (def: KindDef, from: string, to: string): string | undefined => def.moves.find((m) => m.from === from && m.to === to)?.label;

/** What a public reader of a request is shown: all of it, and all there is. */
export async function publicView(ctx: AppContext, p: Principal, f: Found, log?: PublicLog): Promise<PublicView> {
  const { item, kind } = f;
  const def = kind.definition;
  const reader = readerOfPublic(f);
  const stream = log ?? (await logOf(ctx, f));
  const repeats = item.links.filter((l) => l.rel === 'duplicates').map((l) => l.target);
  const [space, members, owners, holders, body, became, first, line, approval] = await Promise.all([
    workspaceById(ctx.db, item.workspaceId),
    membersOf(ctx.db, item.orgId, def),
    ownerLabels(ctx.db, [item.owner]),
    people(ctx, item.holders),
    bodyOf(ctx, item),
    becameOf(ctx, p, item),
    pieces(ctx, p, repeats),
    item.enteredFrom && moveNamed(def, item.enteredFrom, item.state) === 'decline' ? citedOn(ctx.db, item.id) : undefined,
    approvalOf(ctx.db, def, item),
  ]);
  const type = typeNamed(def, item.labels['type']);
  const stages = became.flatMap((b) => b.stage ?? []);
  const least = waitsOnWork(def, item.state) && stages.length ? leastOf(stages) : undefined;
  const labels = shownLabels(def, item.labels);
  const again = first[0];
  const filedBy = item.askerId === reader.userId ? await filedByName(ctx, item.id) : undefined;
  const says = approvalSays(approval);
  return {
    public: true,
    key: item.key,
    kind: kind.address,
    kindName: kind.name,
    workspace: space?.slug ?? '',
    title: item.title,
    state: item.state,
    // A request that waits on its work reads where that work stands (VAN-3211).
    stateText: least && least !== 'dropped' ? STAGE_WORDS[least] : (stateOf(def, item.state)?.text ?? item.state),
    class: item.class,
    since: dayOf(item.stateSince),
    filed: dayOf(stream.events.find((e) => e.data.type === 'created')?.at ?? item.createdAt),
    yours: item.askerId === reader.userId,
    askers: askersOf(item).length,
    asks: isAsker(item, reader.userId),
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
    questions: item.questions.flatMap((q) => {
      if (!askedOfPublic(q, item, reader)) return [];
      const c = questionCard({ id: q.id, text: q.text, ...asWritten(q) });
      return [{ id: c.id, header: c.header, text: c.text, ...(c.why ? { why: c.why } : {}), choices: c.choices, multi: c.multi, ...(c.fields ? { fields: c.fields } : {}), yours: q.to.some((o) => (o.kind === 'user' ? o.id === reader.userId : reader.teamIds.includes(o.id))) }];
    }),
    moves: openMoves(def, item, f.caller, members),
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
