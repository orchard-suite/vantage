/**
 * Where an item's events and its current state are written, in one transaction
 * (VAN-3006, VAN-3007). An append marks where its write starts, so a feed reader
 * stops before it until it commits (VAN-3120); answers a write sent twice with
 * the line it answered the first time; folds the event into the state; and writes
 * the state, its links, and who it names, with the event's copy for the estate's
 * broker. Nothing else writes these tables.
 */
import type { Failed } from './failed-shape.ts';
import { wrote, wroteAt } from '../load/work.ts';
import { queueRoutines } from './routine.ts';
import { queueJobPass } from '../jobs/fire.ts';
import { queueOrderPass } from './order-check.ts';
import { queueLift } from '../steering/lift-queue.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';
import { queueReleasedPass } from '../jobs/released-queue.ts';
import { queueShowcasePass } from '../jobs/showcase-queue.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import { HttpError } from '../http.ts';
import type { Surface } from '../audit.ts';
import { fold, parentOf, replay, type Discarded, type EventData, type ItemEvent, type ItemLink, type ItemState, type LabelValue, type LinkRel, type LiveRun, type Question, type Submitted } from './state.ts';
import type { AnswerFor, Waiter } from './wake-shape.ts';
import type { Grade } from './grade.ts';
import type { Footing } from './footing.ts';
import { criteriaOf, type Tick } from './criteria.ts';
import { ulid } from '../decisions/ulid.ts';
import { toOutbox } from '../events/outbox.ts';
import { openWrite, VersionConflict } from './feed.ts';
import { itemOutboxEvent } from '../events/item-events.ts';
import { keepAsked } from './card-misses.ts';
import { refuseAgentFiling } from './filing.ts';

/**
 * Who made a change, as far as the credential proves it. A person is a person's
 * own sign-in; an agent is a token or grant that names one, or the MCP door; a
 * token is a key with no agent behind it, which a script or an agent may hold
 * as well as a person; an import brings history that already happened; an app
 * is a connector or a module; the system is the hub itself.
 */
export type ActorKind = 'person' | 'agent' | 'token' | 'import' | 'app' | 'system';

export interface Actor {
  readonly userId: string | null;
  readonly kind: ActorKind;
  /** The agent that acted for the person (VAN-2009); null for a person's own act. */
  readonly agentId: string | null;
  /** The run an agent's act belongs to (VAN-3074): one working session of one agent. Absent for a person's own act, an app's, and the hub's. */
  readonly run?: string | null;
  /** A run no person started, as its caller named its kind (`routine:<install>`, `delegation:<number>`, VAN-2018); absent for a session a person opened. */
  readonly background?: string | null;
  /** The key the change came through; absent for a sign-in with no key of the hub's. */
  readonly tokenId?: string | null;
  /** Where the change came from: a surface, with the client a person acted through when it was another app's, or a module's own app. */
  readonly surface: Surface | `${Surface}:${string}` | `app:${string}`;
}

/** The hub itself, when it moves an item on its proof or acts on what an item became. */
export const HUB: Actor = { userId: null, kind: 'system', agentId: null, surface: 'system' };

/** Who an item names besides its workspace's members: a person or a team, and why. */
export interface Named {
  readonly kind: 'user' | 'team';
  readonly id: string;
  readonly why: string;
}

interface ItemRow {
  readonly id: string;
  readonly org_id: string;
  readonly kind_id: string;
  readonly workspace_id: string;
  readonly series_id: string;
  readonly number: number;
  readonly key: string;
  readonly ref: string | null;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly asker_id: string | null;
  readonly asker_agent: string | null;
  readonly submitted: Submitted | null;
  readonly entered_from: string | null;
  readonly holders: string[];
  readonly labels: Record<string, LabelValue>;
  readonly revision: string | null;
  readonly body_id: string | null;
  readonly claim_user: string | null;
  readonly claim_until: Date | null;
  readonly claim_agent: string | null;
  readonly claim_run: string | null;
  readonly resume_agent: string | null;
  readonly resume_run: string | null;
  readonly resume_until: Date | null;
  readonly resume_woke: boolean;
  readonly waiter: Waiter | null;
  readonly answer: AnswerFor | null;
  readonly failed: Failed | null;
  readonly showcase: ItemState['showcase'];
  readonly live: LiveRun | null;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly delegated_agent: string | null;
  readonly delegated_user: string | null;
  readonly delegated_by: string | null;
  readonly held_back: boolean;
  readonly scope: string | null;
  readonly worked_by: string[];
  readonly worked_in: Record<string, string> | null;
  readonly watchers: string[];
  readonly runs: number;
  readonly rank: string | null;
  readonly position: string | number;
  readonly events: number;
  readonly notes: number;
  readonly files: number;
  readonly state_since: Date;
  readonly began: Date | null;
  /** The attested day, read as text so no time zone touches it. */
  readonly attested_day: string | null;
  readonly grade: Grade | null;
  readonly discarded: Discarded | null;
  readonly footing: Footing | null;
  readonly ticks: readonly Tick[] | null;
  readonly questions: readonly Question[] | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const iso = (d: Date | string): string => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/**
 * The answer a write with this key already gave, when one did. A key is the
 * caller's own: another caller's key is refused, so it never reads an answer
 * that was not theirs.
 */
export async function answered(tx: Db, orgId: string, key: string | undefined, actorId: string | null): Promise<{ answer: string; itemId: string; key: string } | undefined> {
  if (!key) return undefined;
  const row = await maybe<{ answer: string; item_id: string; actor_id: string | null; item_key: string }>(tx, 'select k.answer, k.item_id, k.actor_id, i.key as item_key from item_event_keys k left join item_rows i on i.id = k.item_id where k.org_id = $1 and k.key = $2', [orgId, key]);
  if (!row) return undefined;
  if (row.actor_id !== actorId) throw new HttpError(409, 'that Idempotency-Key was used by another caller; make a new one for each write');
  return { answer: row.answer, itemId: row.item_id, key: row.item_key ?? '' };
}

type LinkRow = { item_id: string; rel: LinkRel; target: string; share: number | null };
const linkOf = (l: LinkRow): ItemLink => ({ rel: l.rel, target: l.target, ...(l.share !== null ? { share: Number(l.share) } : {}) });

export async function stateById(db: Db, id: string, lock = false): Promise<ItemState | undefined> {
  const row = await maybe<ItemRow>(db, `select *, to_char(attested, 'YYYY-MM-DD') as attested_day from item_rows where id = $1${lock ? ' for update' : ''}`, [id]);
  if (!row) return undefined;
  const links = await db.query<LinkRow>('select item_id, rel, target, share from item_links where item_id = $1 order by ord', [id]);
  return stateOf(row, links.map(linkOf));
}

/** One item's state, read with the request's other states in one pair of statements (VAN-3123). A read's state: a write reads its own inside its transaction. */
export async function stateRead(db: Db, id: string): Promise<ItemState | undefined> {
  return byId('item-state', id, ['item_rows', 'item_links'], async (ids) => new Map((await statesByIds(db, ids)).map((s) => [s.id, s])));
}

/** Many items' states in two reads, in the order of the ids asked; an id with no item is left out. */
export async function statesByIds(db: Db, ids: readonly string[]): Promise<ItemState[]> {
  if (!ids.length) return [];
  const rows = await db.query<ItemRow>(`select *, to_char(attested, 'YYYY-MM-DD') as attested_day from item_rows where id = any($1::text[])`, [[...ids]]);
  const links = new Map<string, ItemLink[]>();
  for (const l of await db.query<LinkRow>('select item_id, rel, target, share from item_links where item_id = any($1::text[]) order by item_id, ord', [[...ids]])) (links.get(l.item_id) ?? links.set(l.item_id, []).get(l.item_id)!).push(linkOf(l));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [stateOf(row, links.get(id) ?? [])] : [];
  });
}

function stateOf(row: ItemRow, links: ItemLink[]): ItemState {
  return {
    id: row.id,
    orgId: row.org_id,
    kindId: row.kind_id,
    workspaceId: row.workspace_id,
    series: row.series_id,
    number: Number(row.number),
    key: row.key,
    ref: row.ref,
    title: row.title,
    state: row.state,
    class: row.class,
    askerId: row.asker_id,
    askerAgent: row.asker_agent,
    submitted: row.submitted,
    enteredFrom: row.entered_from,
    holders: row.holders,
    labels: row.labels,
    revision: row.revision,
    bodyId: row.body_id,
    claim: row.claim_user && row.claim_until ? { userId: row.claim_user, agentId: row.claim_agent, run: row.claim_run ?? `user:${row.claim_user}`, until: iso(row.claim_until) } : null,
    resume: row.resume_agent && row.resume_run && row.resume_until ? { agentId: row.resume_agent, run: row.resume_run, until: iso(row.resume_until), ...(row.resume_woke ? { woke: true as const } : {}) } : null,
    waiter: row.waiter,
    answer: row.answer ?? null,
    failed: row.failed ?? null,
    showcase: row.showcase ?? null,
    owner: row.owner_kind && row.owner_id ? { kind: row.owner_kind, id: row.owner_id } : null,
    delegate: row.delegated_by ? { agentId: row.delegated_agent, userId: row.delegated_user, by: row.delegated_by } : null,
    heldBack: row.held_back,
    live: row.live ?? null,
    scope: row.scope,
    workedBy: row.worked_by ?? [],
    workedIn: row.worked_in ?? {},
    watchers: row.watchers ?? [],
    runs: Number(row.runs),
    rank: row.rank,
    links,
    position: Number(row.position),
    events: Number(row.events),
    notes: Number(row.notes),
    files: Number(row.files),
    stateSince: iso(row.state_since),
    began: row.began ? iso(row.began) : null,
    attested: row.attested_day,
    grade: row.grade,
    discarded: row.discarded ?? null,
    footing: row.footing ?? null,
    ticks: row.ticks ?? [],
    questions: row.questions ?? [],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export interface AppendInput {
  readonly orgId: string;
  readonly itemId: string;
  readonly before: ItemState | undefined;
  readonly data: EventData;
  readonly actor: Actor;
  readonly key: string | undefined;
  /** The one line the write answers, kept on the event so a repeat answers it again. */
  readonly answer: string;
  /** Who the item names once the event is folded in. */
  readonly named: (after: ItemState) => readonly Named[];
  /** The standing delegation an agent made the event under (VAN-2010), when one gave it the item. */
  readonly under?: string | undefined;
  /** The proposal whose accepted change the event is (VAN-3028). */ readonly proposal?: string | undefined;
  /** A copy of a plan a person made, which an agent may stamp (VAN-3201). */ readonly copy?: true;
}

/** The live channel of one kind: an open roadmap of the kind hears that its items moved, and reads them again as its reader (VAN-3036). The feed's teller sends it (notices.ts). */
export const KIND_CHANNEL_PREFIX = 'vantage_kind';

/** A person's live channel (VAN-3080): their open pages hear that an item they own, hold, claim, or watch moved, or that a run of theirs ended, and read again. */
export const PERSON_CHANNEL_PREFIX = 'vantage_person';

/**
 * The states a transaction's events fold to, written once per item when
 * the events are all in. An item's row, its search words, and who it names
 * are rewritten whole, so a write of several events (a ticket with its
 * comments and files) writes them once, not once per event.
 */
export class PendingStates {
  private readonly items = new Map<string, { state: ItemState; read: number | undefined; named: readonly Named[] }>();
  /** Keeps an item's newest state over the version this transaction first read of it. */
  keep(state: ItemState, read: number | undefined, named: readonly Named[]): void {
    const first = this.items.get(state.id);
    this.items.set(state.id, { state, read: first ? first.read : read, named });
  }
  /** Writes each item's last state; call before anything reads the rows back. */
  async flush(tx: Db): Promise<void> {
    for (const { state, read, named } of this.items.values()) {
      await writeState(tx, state, read);
      await writeNamed(tx, state.id, named);
    }
    this.items.clear();
  }
}

/**
 * Appends one event and writes the state it folds to, or keeps it in
 * `pending` to write with the rest. `before` is read with its row locked
 * (`stateById(tx, id, true)`); a state another write moved in between is
 * refused as a version conflict, which `itemTransaction` tries again.
 */
export async function append(tx: Db, input: AppendInput, pending?: PendingStates): Promise<ItemState> {
  // Counted against its source, and a new item against its workspace; past a limit this refuses, before anything is written (VAN-3107).
  wrote(input.data.type === 'created' ? input.data.workspaceId : undefined);
  if (input.data.type === 'created' && input.actor.kind === 'agent' && !input.copy) await refuseAgentFiling(tx, input.data.kindId, input.actor); // VAN-3201: every way an item is made passes here
  await openWrite(tx);
  const data = stamped(input.before, input.data, input.actor);
  const id = ulid();
  const kindId = input.data.type === 'created' ? input.data.kindId : input.before!.kindId;
  const row = (
    await tx.query<{ position: string | number; at: Date }>(
      'insert into item_events (id, org_id, item_id, kind_id, type, actor_id, actor_kind, surface, data, idempotency_key, answer, agent_id, under_delegation, proposal, run, token_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning position, at',
      [id, input.orgId, input.itemId, kindId, input.data.type, input.actor.userId, input.actor.kind, input.actor.surface, JSON.stringify(data), input.key ?? null, input.answer, input.actor.agentId, input.under ?? null, input.proposal ?? null, input.actor.run ?? null, input.actor.tokenId ?? null],
    )
  )[0]!;
  await keepWhole(tx, { id, position: row.position, orgId: input.orgId, key: input.key ?? null, itemId: input.itemId, actorId: input.actor.userId, answer: input.answer });
  if (input.actor.run) await keepRun(tx, input.orgId, input.actor, row.at, row.position);
  // A question is counted against whoever wrote its card (VAN-0014 point 9).
  if (data.type === 'asked') await keepAsked(tx, input.orgId, input.itemId, { agentId: input.actor.agentId, run: input.actor.run ?? null, person: input.actor.userId !== null, header: data.header });
  wroteAt(Number(row.position));
  const event: ItemEvent = { position: Number(row.position), id, itemId: input.itemId, at: iso(row.at), data, by: input.actor.kind };
  const after = fold(input.before, event, input.orgId);
  const named = input.named(after);
  if (pending) pending.keep(after, input.before?.events, named);
  else {
    await writeState(tx, after, input.before?.events);
    await writeNamed(tx, after.id, named);
  }
  // The estate's broker hears of it once this transaction commits (VAN-6002).
  const kind = await maybe<{ address: string }>(tx, 'select address from item_kinds where id = $1', [after.kindId]);
  await toOutbox(tx, input.orgId, itemOutboxEvent(input, event, after, named, kind?.address ?? ''));
  // A routine that starts on item events reads it once this transaction commits (VAN-3054).
  await queueRoutines(tx, input.orgId);
  // An install that starts on item events reads it once this transaction commits (ORC-0062).
  await queueJobPass(tx, input.orgId);
  // An open order the event touches is carried once this transaction commits (VAN-5049).
  await queueOrderPass(tx, input.orgId);
  // A cap that waits on this item lifts once it ends (VAN-3173).
  await queueLift(tx, input.orgId);
  // An install on stale work reads it once this transaction commits (VAN-3111).
  await queueStalePass(tx, input.orgId);
  // An install on released work reads it once this transaction commits (VAN-3129).
  await queueReleasedPass(tx, input.orgId);
  // An install on finished work reads it once this transaction commits (VAN-3143).
  await queueShowcasePass(tx, input.orgId);
  // Its kind's roadmaps and the people it concerns hear of it from the feed's teller (VAN-3120), never from inside this write.
  return after;
}

/**
 * A release of a live claim carries the end its row held (VAN-3121): beats
 * move that end in the row alone, so the history reads how long the claim
 * was kept, and whether it was renewed, from its release.
 */
function stamped(before: ItemState | undefined, data: EventData, actor: Actor): EventData {
  if (data.type === 'released' && !data.until && before?.claim?.userId === data.userId) return { ...data, until: before.claim.until };
  // A wait an agent run makes on an item it holds keeps that run (ORC-1021): a link it waits on, or a day it starts on. A run that only plans the item waits on nothing. A question keeps its asker itself.
  const holds = !!actor.run && before?.claim?.run === actor.run;
  const by = holds && actor.kind === 'agent' && actor.run && actor.agentId && actor.userId ? { run: actor.run, agentId: actor.agentId, userId: actor.userId } : undefined;
  if (by && data.type === 'linked' && data.rel === 'waits-on') return { ...data, by };
  if (by && data.type === 'changed' && typeof data.labels?.['start'] === 'string') return { ...data, by };
  return data;
}

/**
 * A beat (VAN-3121): moves the end of the live claims a run holds, in their
 * rows, and appends nothing. `item` narrows it to one item, and `within`
 * to claims with less than that many minutes left. Answers the items whose
 * claim it moved.
 */
export async function beatClaims(db: Db, c: { readonly orgId: string; readonly userId: string; readonly run: string; readonly minutes: number; readonly item?: string; readonly within?: number }): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `update item_rows set claim_until = now() + make_interval(mins => $4)
      where org_id = $1 and claim_user = $2 and coalesce(claim_run, 'user:' || claim_user) = $3 and claim_until > now()
        and ($5::text is null or id = $5) and ($6::int is null or claim_until < now() + make_interval(mins => $6))
      returning id`,
    [c.orgId, c.userId, c.run, c.minutes, c.item ?? null, c.within ?? null],
  );
  return rows.map((r) => r.id);
}

/**
 * The rules that hold across the whole log, kept beside it (VAN-3122): the
 * log is split by month, so an event's id and a write's key are unique in
 * their own tables. A key sent again by a write that raced this one fails
 * here, and `itemTransaction` runs that write again to read its answer.
 */
async function keepWhole(tx: Db, e: { readonly id: string; readonly position: string | number; readonly orgId: string; readonly key: string | null; readonly itemId: string; readonly actorId: string | null; readonly answer: string }): Promise<void> {
  await tx.query('insert into item_event_ids (id, position) values ($1, $2)', [e.id, e.position]);
  if (e.key) await tx.query('insert into item_event_keys (org_id, key, item_id, actor_id, answer, position) values ($1, $2, $3, $4, $5, $6)', [e.orgId, e.key, e.itemId, e.actorId, e.answer, e.position]);
}

/**
 * The month pieces of the log that events at these times land in, made
 * when missing (VAN-3122). Run it before a transaction that writes events
 * with times of their own, never inside one: a piece is attached to the log.
 */
export async function makeMonths(db: Db, times: readonly string[]): Promise<number> {
  if (!times.length) return 0;
  const sorted = [...times].sort();
  return Number((await db.query<{ made: number }>('select item_event_months($1::timestamptz, $2::timestamptz) as made', [sorted[0], sorted[sorted.length - 1]]))[0]?.made ?? 0);
}

/**
 * The run's row, kept with each event it makes (VAN-3074): it starts with
 * its first event and its last act moves with each one. A run belongs to
 * the person it first acted for; a call from another person that names it
 * leaves the row as it is. An event written under a run that was joined to
 * a session as a piece (VAN-3167) counts for the session.
 */
async function keepRun(tx: Db, orgId: string, actor: Actor, at: Date, position: string | number): Promise<void> {
  await tx.query(
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, position, background) 
       values ($1, coalesce((select rp.run from run_parts rp where rp.org_id = $1 and rp.part = $2 and $6::bigint between rp.first and rp.last), $2), $3, $4, $5, $5, 1, $6, $7)
       on conflict (org_id, id) do update set last_at = greatest(runs.last_at, excluded.last_at), events = runs.events + 1, agent_id = coalesce(runs.agent_id, excluded.agent_id), position = greatest(runs.position, excluded.position),
         background = coalesce(runs.background, excluded.background)
       where runs.user_id is not distinct from excluded.user_id`,
    [orgId, actor.run, actor.userId, actor.agentId, at, position, actor.background ?? null],
  );
}

/** An item's search words: its title, key, label values, and body. One expression, so an item written and an item put back in the index read the same. */
export function searchSql(title: string, key: string, labels: string, bodyId: string): string {
  return `to_tsvector('english', ${title} || ' ' || ${key} || ' ' || coalesce((select string_agg(value::text, ' ') from jsonb_each_text(${labels})), '') || ' ' || coalesce((select text from item_bodies where id = ${bodyId}), ''))`;
}

/** Puts an item's stored title and search words right after its text was masked in place (VANW-909); an item out of the index stays out. */
export async function reindexMasked(db: Db, itemId: string, title: string): Promise<void> {
  await db.query(`update item_rows set title = $2, search = case when search is null then null else ${searchSql('$2', 'key', 'labels', 'body_id')} end where id = $1`, [itemId, title]);
}

/**
 * Takes a workspace's items out of the search index, or puts them back
 * (VAN-3077). An archived workspace's items are in no search, so their
 * words are not in the index for a search to read past.
 */
export async function indexWorkspaceItems(db: Db, workspaceId: string, on: boolean): Promise<void> {
  await db.query(`update item_rows set search = ${on ? searchSql('title', 'key', 'labels', 'body_id') : 'null'} where workspace_id = $1`, [workspaceId]);
}

/** How many lines of its Done when are open, and how many of those its work meets: every one, since proof meets each line (VAN-3129, VAN-3138); none for an item with no body. */
async function openLines(db: Db, s: Pick<ItemState, 'bodyId' | 'ticks'>): Promise<OpenLines> {
  if (!s.bodyId) return { all: 0, work: 0 };
  return openIn((await maybe<{ text: string }>(db, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '', s.ticks);
}

/** How many lines of a body's Done when are open once these ticks are in. */
export function openIn(text: string, ticks: ItemState['ticks']): OpenLines {
  const open = criteriaOf(text, ticks).filter((c) => !c.tick).length;
  return { all: open, work: open };
}

export interface OpenLines {
  readonly all: number;
  readonly work: number;
}

/**
 * Counts the open lines of each item that has no count yet (VAN-3129): the
 * items written before the hub kept them. Answers how many it counted.
 */
export async function backfillLines(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; body_id: string | null; ticks: ItemState['ticks'] }>('select id, body_id, ticks from item_rows where open_lines is null order by id');
  for (const r of rows) {
    const open = await openLines(db, { bodyId: r.body_id, ticks: r.ticks });
    await db.query('update item_rows set open_lines = $2, open_work = $3 where id = $1 and open_lines is null', [r.id, open.all, open.work]);
  }
  return rows.length;
}

/** An item row's columns, in the order `rowOf` answers their values; its search words are worked out beside them (`searchSql`). */
export const ITEM_COLUMNS = ['id', 'org_id', 'kind_id', 'workspace_id', 'number', 'key', 'ref', 'title', 'state', 'class', 'asker_id', 'holders', 'labels', 'revision', 'body_id', 'parent_id', 'position', 'events', 'notes', 'files', 'state_since', 'created_at', 'updated_at', 'claim_user', 'claim_until', 'runs', 'rank', 'claim_agent', 'claim_run', 'owner_kind', 'owner_id', 'delegated_agent', 'delegated_user', 'delegated_by', 'scope', 'worked_by', 'watchers', 'began', 'attested', 'asker_agent', 'submitted', 'entered_from', 'worked_in', 'grade', 'resume_agent', 'resume_run', 'resume_until', 'live', 'discarded', 'footing', 'ticks', 'open_lines', 'open_work', 'held_back', 'questions', 'waiter', 'resume_woke', 'showcase', 'series_id', 'answer', 'failed'] as const;

/** An item's state as its row's values, in the order of ITEM_COLUMNS, each json value as text, the way the driver takes it. */
export function rowOf(s: ItemState, open: OpenLines): unknown[] {
  return [s.id, s.orgId, s.kindId, s.workspaceId, s.number, s.key, s.ref, s.title, s.state, s.class, s.askerId, JSON.stringify(s.holders), JSON.stringify(s.labels), s.revision, s.bodyId, parentOf(s), s.position, s.events, s.notes, s.files, s.stateSince, s.createdAt, s.updatedAt, s.claim?.userId ?? null, s.claim?.until ?? null, s.runs, s.rank, s.claim?.agentId ?? null, s.claim?.run ?? null, s.owner?.kind ?? null, s.owner?.id ?? null, s.delegate?.agentId ?? null, s.delegate?.userId ?? null, s.delegate?.by ?? null, s.scope, JSON.stringify(s.workedBy), JSON.stringify(s.watchers), s.began, s.attested, s.askerAgent, s.submitted ? JSON.stringify(s.submitted) : null, s.enteredFrom, JSON.stringify(s.workedIn), s.grade, s.resume?.agentId ?? null, s.resume?.run ?? null, s.resume?.until ?? null, s.live ? JSON.stringify(s.live) : null, s.discarded ? JSON.stringify(s.discarded) : null, s.footing ? JSON.stringify(s.footing) : null, JSON.stringify(s.ticks), open.all, open.work, s.heldBack, JSON.stringify(s.questions), s.waiter ? JSON.stringify(s.waiter) : null, s.resume?.woke === true, s.showcase ? JSON.stringify(s.showcase) : null, s.series, s.answer ? JSON.stringify(s.answer) : null, s.failed ? JSON.stringify(s.failed) : null];
}

/**
 * Writes an item's row: a new one when `read` is undefined, otherwise over
 * the version (its count of events) the write read. A beat moves a live
 * claim's end without an event (VAN-3121), so the same claim keeps the
 * later of its two ends.
 */
async function writeState(tx: Db, s: ItemState, read: number | undefined): Promise<void> {
  const open = await openLines(tx, s);
  const values = rowOf(s, open);
  const search = searchSql('$8', '$6', '$13::jsonb', '$15');
  if (read === undefined) {
    await tx.query(`insert into item_rows (${ITEM_COLUMNS.join(', ')}, search) values (${ITEM_COLUMNS.map((_, i) => `$${i + 1}`).join(', ')}, ${search})`, values);
  } else {
    const written = await tx.query(
      `update item_rows set kind_id = $3, workspace_id = $4, number = $5, key = $6, ref = $7, title = $8, state = $9, class = $10, asker_id = $11, holders = $12, labels = $13, revision = $14, body_id = $15, parent_id = $16, position = $17, events = $18, notes = $19, files = $20, state_since = $21, created_at = $22, updated_at = $23, claim_user = $24, claim_until = case when claim_user is not distinct from $24 and coalesce(claim_run, 'user:' || claim_user) is not distinct from $29 then greatest(claim_until, $25::timestamptz) else $25 end, runs = $26, rank = $27, claim_agent = $28, claim_run = $29, owner_kind = $30, owner_id = $31, delegated_agent = $32, delegated_user = $33, delegated_by = $34, scope = $35, worked_by = $36, watchers = $37, began = $38, attested = $39, asker_agent = $40, submitted = $41, entered_from = $42, worked_in = $43, grade = $44, resume_agent = $45, resume_run = $46, resume_until = $47, live = $48, discarded = $49, footing = $50, ticks = $51, open_lines = $52, open_work = $53, held_back = $54, questions = $55, waiter = $56, resume_woke = $57, showcase = $58, series_id = $59, answer = $60, failed = $61, search = ${search} where id = $1 and org_id = $2 and events = $62 returning id`,
      [...values, read],
    );
    if (!written.length) throw new VersionConflict(s.id);
  }
  await tx.query('delete from item_links where item_id = $1', [s.id]);
  for (const l of s.links) await tx.query('insert into item_links (item_id, rel, target, share) values ($1, $2, $3, $4)', [s.id, l.rel, l.target, l.share ?? null]);
}

/** Replaces who an item names; written with each event, and again when its kind's roster resolves differently. */
export async function writeNamed(tx: Db, itemId: string, named: readonly Named[]): Promise<void> {
  await tx.query('delete from item_named where item_id = $1', [itemId]);
  const seen = new Set<string>();
  for (const n of named) {
    const k = `${n.kind}:${n.id}:${n.why}`;
    if (seen.has(k)) continue;
    seen.add(k);
    await tx.query('insert into item_named (item_id, subject_kind, subject_id, why) values ($1, $2, $3, $4)', [itemId, n.kind, n.id, n.why]);
  }
}

interface EventRow {
  readonly position: string | number;
  readonly id: string;
  readonly item_id: string;
  readonly at: Date;
  readonly data: EventData;
  readonly actor_kind: NonNullable<ItemEvent['by']>;
}

const eventOf = (r: EventRow): ItemEvent => ({ position: Number(r.position), id: r.id, itemId: r.item_id, at: iso(r.at), data: r.data, by: r.actor_kind });

/** Every event of one item in order; for a rebuild, never for a read an agent asks for. */
export async function logOf(db: Db, itemId: string): Promise<ItemEvent[]> {
  return (await db.query<EventRow>('select position, id, item_id, at, data, actor_kind from item_events where item_id = $1 order by position', [itemId])).map(eventOf);
}

/** The state an item's log folds to, beside the state the table holds; equal when the table comes from the events and its live claim's end. */
export async function rebuild(db: Db, itemId: string): Promise<{ folded: ItemState | undefined; stored: ItemState | undefined }> {
  const stored = await stateById(db, itemId);
  const folded = replay(await logOf(db, itemId), stored?.orgId ?? '');
  // A live claim's end lives in its row, moved by beats the log never saw (VAN-3121).
  const live = folded?.claim && stored?.claim && folded.claim.userId === stored.claim.userId && folded.claim.run === stored.claim.run && stored.claim.until > folded.claim.until;
  // A key's code lives on its series (VAN-3144): a rename moves the key with no event on the item.
  const keyed = folded && stored && folded.series === stored.series && folded.number === stored.number ? { ...folded, key: stored.key } : folded;
  return { folded: live ? { ...keyed!, claim: { ...keyed!.claim!, until: stored!.claim!.until } } : keyed, stored };
}

/**
 * Gives each done item that has no grade the one its log folds to
 * (VAN-3079): the items done before grades were kept. It writes only the
 * grade, so a rebuild agrees, and it finds nothing once every done item
 * has one. Answers how many it graded.
 */
export async function backfillGrades(db: Db): Promise<number> {
  const ids = await db.query<{ id: string; org_id: string }>("select id, org_id from items where class = 'done' and grade is null order by id");
  for (const { id, org_id } of ids) {
    const folded = replay(await logOf(db, id), org_id);
    if (folded?.grade) await db.query('update items set grade = $2 where id = $1 and grade is null', [id, folded.grade]);
  }
  return ids.length;
}

/** An event as the hub that made it keeps it: its id, its time, who made it, and the line it answered. */
export interface KeptEvent {
  readonly id: string;
  readonly v: number;
  readonly at: string;
  readonly data: EventData;
  readonly actorId: string | null;
  readonly actorKind: ActorKind;
  readonly surface: string;
  readonly agentId: string | null;
  readonly run: string | null;
  readonly under: string | null;
  readonly proposal: string | null;
  readonly key: string | null;
  readonly answer: string;
}

interface KeptRow {
  readonly id: string;
  readonly v: number;
  readonly at: Date;
  readonly data: EventData;
  readonly actor_id: string | null;
  readonly actor_kind: ActorKind;
  readonly surface: string;
  readonly agent_id: string | null;
  readonly run: string | null;
  readonly under_delegation: string | null;
  readonly proposal: string | null;
  readonly idempotency_key: string | null;
  readonly answer: string;
}

/** Every event of one item in order, whole, for an export that carries its history to another hub. */
export async function keptLog(db: Db, itemId: string): Promise<KeptEvent[]> {
  const rows = await db.query<KeptRow>('select id, v, at, data, actor_id, actor_kind, surface, agent_id, run, under_delegation, proposal, idempotency_key, answer from item_events where item_id = $1 order by position', [itemId]);
  return rows.map((r) => ({ id: r.id, v: Number(r.v), at: iso(r.at), data: r.data, actorId: r.actor_id, actorKind: r.actor_kind, surface: r.surface, agentId: r.agent_id, run: r.run, under: r.under_delegation, proposal: r.proposal, key: r.idempotency_key, answer: r.answer }));
}

/**
 * Brings an item in from another hub with its whole history (VAN-3045):
 * each event is appended as it was, with its id, its time, and who made
 * it, and the one fold turns them into the state, written once. It is
 * history arriving, not a change, so the broker and the routines hear
 * nothing of it. 
 */
export async function restore(tx: Db, orgId: string, itemId: string, events: readonly KeptEvent[], named: (after: ItemState) => readonly Named[]): Promise<ItemState> {
  await openWrite(tx);
  let state: ItemState | undefined;
  for (const e of events) {
    const kindId = e.data.type === 'created' ? e.data.kindId : state?.kindId;
    if (!kindId) throw new Error(`event ${e.id} comes before item ${itemId} was created`);
    const row = (
      await tx.query<{ position: string | number; at: Date }>(
        'insert into item_events (id, org_id, item_id, kind_id, type, v, actor_id, actor_kind, surface, at, data, idempotency_key, answer, agent_id, under_delegation, proposal, run) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) returning position, at',
        [e.id, orgId, itemId, kindId, e.data.type, e.v, e.actorId, e.actorKind, e.surface, e.at, JSON.stringify(e.data), e.key, e.answer, e.agentId, e.under, e.proposal, e.run],
      )
    )[0]!;
    await keepWhole(tx, { id: e.id, position: row.position, orgId, key: e.key, itemId, actorId: e.actorId, answer: e.answer });
    state = fold(state, { position: Number(row.position), id: e.id, itemId, at: iso(row.at), data: e.data, by: e.actorKind }, orgId);
  }
  if (!state) throw new Error(`item ${itemId} has no events`);
  await writeState(tx, state, undefined);
  await writeNamed(tx, state.id, named(state));
  return state;
}
