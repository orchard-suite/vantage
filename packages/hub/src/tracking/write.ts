/**
 * The verbs that change an item (VAN-5001): put, move, hold, release, note, attach, link; an agent's forms of them are in work.ts.
 * Each commits alone, in one transaction that locks only its items' rows (VAN-3120), appends one event, and answers one line.
 * A write sent twice with the same key answers the first line again and changes nothing.
 */
import { intakeAsker } from './intake-asker.ts';
import { kindToFile } from './projects.ts';
import { rekind } from './rekind.ts';
import { mint } from './codes.ts';
import { tooLong } from '@vantage/model/too-long';
import { queueGrant } from '../jobs/grant.ts';
import { pinOf } from './footing-read.ts';
import type { Marks } from './footing.ts';
import { applyMarks, shakenWork } from './shaken.ts';
import { bodyOf } from './read.ts';
import { orphanHint } from './facts.ts';
import type { AppContext } from '../context.ts';
import { backgroundOf, isAgent, runOf, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { accessibleWorkspaces, lockText, workspaceLock, type LockedWorkspace } from '../authz.ts';
import { lockedItemText } from './mirrored.ts';
import { classOf, kindNamed, rootOf, type KindDef, type KindRow } from './kinds.ts';
import { filedByTeam, startOf } from './took-on.ts';
import { dayNames } from '../journal/goal-notes.ts';
import { attests, checkMove, membersOf, namedBy, passes, type Members } from './gate.ts';
import { groundOf } from './ground.ts';
import { gradeOfMove } from './grade.ts';
import { isProofClose } from './proof-close.ts';
import { answered, append, beatClaims, PendingStates, stateById, type Actor, type ActorKind } from './store.ts';
import { agentWorker, CLAIM_MINUTES, NEXT_ROUND, NOTE_MAX, TITLE_MAX, WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE, working, type Claim, type EventData, type ItemState, type LabelValue, type Owner } from './state.ts';
import { findItem, findItems, requireAuthor, requireAuthorOrAsker, requireNotManaged, type Found } from './access.ts';
import { goalUnderGoal, refuseContributor, refuseLoop, refuseNotPart } from './links.ts';
import { appKindIds, requireApp, requirePerson } from './apps.ts';
import { dependents, rework } from './worked.ts';
import { takeOn } from './take-on.ts';
import { placement, type Place, type Placement } from './rank.ts';
import { planned, refuseOpenClose } from './plans.ts';
import { checkTags, spaceTags, tagEvent } from './tags.ts';
import { ownership } from './ownership.ts';
import { checkDates } from './dates.ts';
import { checkLabels, goalLabels, needsLabels, withRequired } from './labels.ts';
import { afterWrite } from './write-after.ts';
import { checkScope, defaultsFor, delegationOf, isOwner, ownerOf } from './owner.ts';
import { noticeWrite, type Appended } from './notify-items.ts';
import { interruptStopped } from '../sprout/start-ends.ts';
import { noticeRefusal, PolicyRefusal, Underway } from './under.ts';
import { blockIn, isProposal, planOfProposal } from './proposal.ts';
import { checkedEvent } from './plan-refresh.ts';
import { landPictures } from './answer-pictures.ts';
import { acceptProposal } from './proposal-accept.ts';
import { isRequest } from './risk.ts';
import { requireFiles } from '../filers.ts';
import { actOnInsights } from '../insights/insight.ts';
import { settleProposals } from './proposal-settle.ts';
import { personByAddress } from '../auth/people.ts';
import { clockOf } from '../day.ts';
import { holderLabel, releaseHow } from './liveness.ts';
import { claimedBy, fence, refuseFenced } from './fence.ts';
import { taskEnds } from './task-drop.ts';
import { refuseLockedWork } from './lock.ts';
import { withFreed } from './freed.ts';
import { itemTransaction } from './feed.ts';
import { editBody } from './body.ts';
import { readsHard } from '../writing/on-write.ts';
import { keepTitles } from '../writing/title.ts';
import { provable } from '../writing/prove-judge.ts';
import { refuseAgentFiling } from './filing.ts';
import { shapeOfKind } from '../writing/title-judge.ts';
import { sending, sentWith } from './checkpoint-sent.ts';
import type { MoveInput } from './move-shape.ts';
import { meantState } from './move-word.ts';
import { shapeLines } from './roadmap-shape.ts';
import { stillAsked } from './still-asked.ts';
import { indexItem } from '../decisions/citations.ts';

/** What a write answers: one line, and the item as it stands after. */
export interface WriteAnswer {
  readonly status: 'done' | 'unchanged' | 'repeat';
  readonly line: string;
  readonly key: string;
  /** What an accepted refresh left as it is, each with why: its item moved since it was read. */
  readonly left?: readonly string[];
}

export function actorOf(p: Principal): Actor {
  if (p.mirror) return { userId: `connector:${p.mirror.sourceId}`, kind: 'app', agentId: null, surface: `app:connector:${p.mirror.sourceId}` };
  if (p.module) return { userId: `app:${p.module.clientId}`, kind: 'app', agentId: null, surface: `app:${p.module.clientId}` };
  // A person who acted through a module's client is the actor, and the module is where it came from. An agent acts for its person, and both are recorded.
  // An agent's act names its run (VAN-3074): the one it sent, else its agent's own; a person's own act names none.
  // A person is only a person's own sign-in: a key with no agent, or an issuer bearer from no named client, is a token, since a script holds one as easily as a person.
  const agent = isAgent(p);
  const run = agent ? (p.run ?? p.session ?? (p.agent ? runOf(p) : null)) : null;
  const key = !agent && (p.via === 'token' || (p.via === 'issuer' && !p.client));
  const kind: ActorKind = p.importing ? 'import' : agent ? 'agent' : key ? 'token' : 'person';
  return { userId: p.userId, kind, agentId: p.agent?.id ?? null, ...(run ? { run } : {}), ...(run && p.background ? { background: backgroundOf(p) } : {}), ...(p.token ? { tokenId: p.token.id } : {}), surface: p.client ? `${p.surface}:${p.client}` : p.surface };
}

/** A write sent again answers what it answered the first time, before any read: the item may have moved out of the caller's sight since. */
export async function repeat(ctx: AppContext, p: Principal, key: string | undefined): Promise<WriteAnswer | undefined> {
  // A key is the actor's own, and a module acts as its app.
  const prior = await answered(ctx.db, p.orgId, key, actorOf(p).userId);
  return prior ? { status: 'repeat', line: prior.answer, key: prior.key } : undefined;
}

export interface Commit {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly key: string | undefined;
  /** An import brings history that already happened across, so nobody is told about it again. */
  readonly quiet?: true;
  /** It brings an item from elsewhere as it stands there (an import, a door): what it already says is not weighed again. */ readonly brought?: true;
  /** It copies a plan a person already made (Start one like this, VAN-0007): an agent's copy passes the filing door (VAN-3201). */ readonly copy?: true;
}

/** One event a write makes: the item it lands on, and for an accepted proposal's change, the proposal it names and who that item names. */
export interface Pending {
  readonly id: string;
  readonly data: EventData;
  /** The proposal whose accepted change this is (VAN-3028). */
  readonly proposal?: string;
  /** Who the item names after it, when it is not of the write's own kind. */
  readonly named?: (s: ItemState) => ReturnType<typeof namedBy>;
}

/** Runs one write: a repeat answered as before, the item read again under its row lock, and the events `act` makes appended; `act` answers none when nothing would change. */
export async function commit(c: Commit, itemId: string | undefined, act: (tx: Db, before: ItemState | undefined) => Promise<{ events: Pending[]; line: string; key: string; named: (s: ItemState) => ReturnType<typeof namedBy> }>): Promise<WriteAnswer> {
  const appended: Appended[] = [];
  const answer = await written(c, itemId, act, appended).catch(async (err: unknown) => {
    // A refusal under a standing delegation undoes the write, then tells the grantor (VAN-2010).
    if (err instanceof PolicyRefusal) await noticeRefusal(c.ctx, err);
    throw err;
  });
  // Once the write is in, the people its events name are told (VAN-6001), and a run it stopped ends its turn; neither ever fails the write.
  if (appended.length) await Promise.all([interruptStopped(c.ctx, appended), c.quiet ? undefined : noticeWrite(c.ctx, actorOf(c.p), appended)]);
  // An item handed to an agent is worked as its person, so the runtime is asked whether it holds their grant (VAN-3114).
  for (const a of appended) if (a.data.type === 'delegated' && a.data.to) await queueGrant(c.ctx, c.ctx.db, c.p.orgId, a.data.to.by);
  return answer;
}

/** A locked workspace takes no item write (VAN-3076), whoever asks: a live mirror takes only its own connector's, a read-only workspace none; a mirrored item's refusal names it and where to change it. */
async function refuseLocked(tx: Db, p: Principal, workspaceId: string | undefined, prior: ItemState | undefined, seen: Map<string, LockedWorkspace | undefined>): Promise<void> {
  if (!workspaceId) return;
  if (!seen.has(workspaceId)) {
    const ws = await maybe<LockedWorkspace>(tx, 'select w.id, w.slug, w.read_only, w.disabled_at, exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live) as mirror_live from workspaces w where w.id = $1', [workspaceId]);
    const lock = ws ? workspaceLock(ws) : undefined;
    const writer = lock === 'mirror' && p.mirror?.workspaceId === workspaceId;
    seen.set(workspaceId, ws && lock && !writer ? ws : undefined);
  }
  const locked = seen.get(workspaceId);
  if (locked) throw forbidden(prior ? await lockedItemText(tx, locked, prior) : await lockText(tx, locked));
}

async function written(c: Commit, itemId: string | undefined, act: Parameters<typeof commit>[2], appended: Appended[]): Promise<WriteAnswer> {
  return itemTransaction(c.ctx.db, async (tx) => {
    const prior = await answered(tx, c.p.orgId, c.key, actorOf(c.p).userId);
    if (prior) return { status: 'repeat' as const, line: prior.answer, key: prior.key };
    const before = itemId ? await stateById(tx, itemId, true) : undefined;
    // A locked workspace refuses before any other rule speaks, so the refusal says why and where to change it (VAN-3076).
    const locks = new Map<string, LockedWorkspace | undefined>();
    await refuseLocked(tx, c.p, before?.workspaceId, before, locks);
    const out = await act(tx, before);
    await fence(tx, c.p, before, out.events);
    await refuseLockedWork(tx, c.p, before, out.events);
    // Any call the claiming run makes on its item renews the claim in its row once half of it has run, so no model spends a turn on a heartbeat (VAN-3121).
    if (before?.claim && claimedBy(before.claim, c.p)) await beatClaims(tx, { orgId: c.p.orgId, userId: c.p.userId, run: runOf(c.p), minutes: CLAIM_MINUTES, item: before.id, within: CLAIM_MINUTES / 2 });
    if (!out.events.length) return { status: 'unchanged' as const, line: out.line, key: out.key };
    // A write changes its own item, and sometimes others beside it (a placement ranks the items shown before it): each folds from its own state.
    const states = new Map<string, ItemState | undefined>(before ? [[before.id, before]] : []);
    const touched = new Set<string>();
    // An agent's events pass the policy of the standing delegation that gives it the item, and name it (VAN-2010).
    const underway = isAgent(c.p) && !c.p.module ? new Underway(tx, c.p) : undefined;
    const pending = new PendingStates();
    for (const [i, e] of out.events.entries()) {
      const prior = states.has(e.id) ? states.get(e.id) : await stateById(tx, e.id, true);
      await refuseLocked(tx, c.p, prior?.workspaceId ?? (e.data.type === 'created' ? e.data.workspaceId : undefined), prior, locks);
      await taskEnds(c.ctx, tx, c.p, prior, e.data);
      const under = await underway?.judge(e.id, prior, e.data, out.events);
      // The key rides on the first event: a repeat finds it and answers the line, and the rest of the write is already in.
      const after = await append(tx, { orgId: c.p.orgId, itemId: e.id, before: prior, data: e.data, actor: actorOf(c.p), key: i === 0 ? c.key : undefined, answer: out.line, named: e.named ?? out.named, under, proposal: e.proposal, ...(c.copy ? { copy: true as const } : {}) }, pending);
      states.set(e.id, after);
      appended.push({ before: prior, after, data: e.data });
      touched.add(e.id);
      if ((e.data.type === 'linked' || e.data.type === 'unlinked') && (e.data.rel === 'part-of' || e.data.rel === 'toward')) touched.add(e.data.target);
    }
    await pending.flush(tx);
    // What the write left on a roadmap that wants a fix is told to its writer now, so no finding is left for later (VAN-3195).
    const shape = await shapeLines(tx, c.p, appended, c.quiet || c.brought, actorOf(c.p).run ?? undefined);
    // A worked item moves with its proof, in this same transaction: the item itself, its parent, and whatever names it as proof.
    const moved = await rework(tx, c.p.orgId, [...touched, ...(await dependents(tx, [...touched]))], appended);
    // An insight that an item came from, or that links what it became, is acted on (VAN-3032).
    const acted = [...(await actOnInsights(tx, c.p.orgId, out.events)).map((a) => `${a} acted on`), ...(await settleProposals(tx, [...touched], appended))];
    // A question the agent's own side asked, still open after it changed the item, is named with its withdraw (VAN-3137).
    const asked = before ? stillAsked(c.p, states.get(before.id), out.events) : '';
    const line = `${out.line}${moved.length ? `; by its proof, ${moved.join(', ')} moved` : ''}${acted.length ? `; ${acted.join(', ')}` : ''}${asked}${shape}`;
    return { status: 'done' as const, line, key: out.key };
  });
}

/** What a new item of an orders list is told: work starts one way now (VAN-3211). */
export const NO_NEW_ORDER = 'the old orders list takes no new item: work starts one way now (VAN-3211). Press Start on an item, send start: true on it, or run a plan; each started item keeps who started it, when, and what they said';

export interface PutInput {
  /** The kind's prefix, for a new item or one named by the owner's key. */
  readonly kind?: string | undefined;
  /** With another kind alone: why the item leaves an area of its space (VAN-2033). */
  readonly why?: string | undefined;
  /** An item to change, by its key (VAN-12) or owner's key (VAN:forms/1842). */
  readonly item?: string | undefined;
  /** The owner's own key for an item another system keeps: put by it is safe to send twice. */
  readonly ref?: string | undefined;
  readonly title?: string | undefined;
  readonly labels?: Readonly<Record<string, unknown>> | undefined;
  readonly revision?: string | undefined;
  readonly body?: string | undefined;
  /** How a body changes: each old string matches the body exactly once and becomes the new one. */
  readonly edits?: readonly { readonly old: string; readonly new: string }[] | undefined;
  /** The item this one is part of, by key. */
  readonly parent?: string | undefined;
  /** Where it goes among the items of its kind in its horizon; with `plan`, where it goes in that plan. */
  readonly place?: Place | undefined;
  /** The plan it is in (VAN-3211), by key or name; null takes it out, to the backlog. */ readonly plan?: string | null | undefined;
  /** Its tags (VAN-3219), the whole set, from its space's list; an empty list takes them all off. */ readonly tags?: readonly string[] | undefined;
  /** Who answers for it (VAN-3024): me, a person by email, or team:<slug>; null leaves it with nobody. A new item with none takes its scope's steward, then the person who asked for it, then its space's owner. */
  readonly owner?: string | null | undefined;
  /** The scope it serves, from the scope tree; null serves its workspace's. A new item with none serves its workspace's. */
  readonly scope?: string | null | undefined;
  /** The owner hands it to agents: true for any agent acting for the owner, an agent by id or name for that one, false to take it back. */
  readonly delegate?: boolean | string | undefined;
  /** For a new item a module files for a person, as the event door does: that person, by id. A person's own put asks for themselves. */
  readonly asker?: string | undefined;
  /** The title is another system's words (a roadmap import, an event), held to the stored limit, never the written one (VAN-0010). */
  readonly copied?: boolean | undefined;
  /** The hub wrote the title for the caller, from its own words or a person's (an order, a proposal it files): never refused as an agent's (VAN-0023). */
  readonly byHub?: boolean | undefined;
  /** The writer's mark on each approved item a new body would make stale, by key (VAN-3111). */
  readonly touches?: Marks | undefined;
  /** For a new item: the items it waits on, by key, in order, linked in the same act that makes it, so it is never made without them. */
  readonly waits?: readonly string[] | undefined;
}

/** A put that only delegates: the owner may send it without writing the workspace. */
const onlyDelegates = (input: PutInput): boolean => input.delegate !== undefined && Object.entries(input).every(([k, v]) => v === undefined || ['item', 'kind', 'ref', 'delegate'].includes(k));

/** Makes an item or changes the fields it names, and says what in its words reads hard for a person (VAN-3150). Fields it does not name stay as they are. */
export async function put(ctx: AppContext, p: Principal, input: PutInput, key: string | undefined): Promise<WriteAnswer> {
  // What the hub said of the title it kept, when it reworded the agent's.
  const heard = { said: '' };
  const a = await putItem(ctx, p, input, key, heard);
  return a.status === 'done' && !p.mirror && !p.module && !input.copied ? { ...a, line: `${a.line}${heard.said}${await readsHard(ctx, p, a.key, heard.said ? { ...input, title: undefined } : input)}` } : a;
}

async function putItem(ctx: AppContext, p: Principal, input: PutInput, key: string | undefined, heard: { said: string }): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  let found: Found | undefined;
  if (input.item) found = await findItem(ctx, p, input.item);
  else if (input.ref && input.kind) found = await findItem(ctx, p, `${ownerKind(input.kind)}:${input.ref}`).catch((err: unknown) => (err instanceof HttpError && err.status === 404 ? undefined : Promise.reject(err)));
  // An agent's new or changed title is one a newcomer can read, read by what its kind is, and reworded by the hub when it is not (VAN-0023); then it fits its line. A plan's title is its name.
  const judged = async (k: KindRow): Promise<void> => {
    if (input.title?.trim() && !input.copied && !input.byHub && input.title !== found?.item.title && rootOf(k.definition) !== 'plan') {
      const kept = await keepTitles(ctx, p, [input.title], shapeOfKind(k.definition), input.body ?? (found ? ((await bodyOf(ctx, found.item)) ?? '') : ''));
      heard.said = kept.said;
      input = { ...input, title: kept.titles[0] };
    }
    const titleMax = input.copied ? TITLE_MAX : WRITTEN_TITLE_MAX;
    if (input.title !== undefined && (!input.title.trim() || input.title.length > titleMax)) {
      const rule = input.copied ? `a title is 1 to ${TITLE_MAX} characters` : WRITTEN_TITLE_RULE;
      throw badRequest(input.title.trim() ? tooLong('title', input.title.length, rule) : rule);
    }
  };
  if (found) {
    await judged(found.kind);
    // An item named with another kind becomes that kind, and moves when the kind is another space's (VAN-3144).
    const next = input.item && input.kind ? await kindNamed(ctx.db, p.orgId, input.kind, found.kind.address.slice(0, found.kind.address.indexOf('/'))) : undefined;
    if (input.item && input.kind && !next) throw new HttpError(404, `no kind ${input.kind}; a kind is a document with a kind block (guide#kinds-and-items)`);
    if (next && next.id !== found.kind.id) {
      const more = (Object.keys(input) as (keyof PutInput)[]).filter((k) => k !== 'item' && k !== 'kind' && k !== 'why' && input[k] !== undefined);
      if (more.length) throw badRequest(`change ${found.item.key}'s kind alone, then its ${more.join(', ')}: its labels and states are the new kind's`);
      return rekind(ctx, p, found, next, key, input.why);
    }
    // Whoever gives a new body to an item approved work rests on hears what it shakes (VAN-3111).
    const told: string[] = [];
    const grounds = input.edits || (input.body !== undefined && input.body !== (await bodyOf(ctx, found.item))) ? [{ kind: 'item' as const, id: found.item.id, key: found.item.key }] : [];
    const shaken = grounds.length || input.touches ? await shakenWork(ctx, p, `${found.item.key}'s new text`, grounds, input.touches, (l) => told.push(l)) : [];
    const a = await afterWrite(ctx, p, await change(ctx, p, found, input, key), input.labels, false);
    if (shaken.length && a.status === 'done') await applyMarks(ctx, p, shaken, input.touches, grounds, `${found.item.key}'s text changed`);
    return told.length && a.status === 'done' ? { ...a, line: [a.line, ...told].join('\n') } : a;
  }
  if (input.touches) throw badRequest('a new item makes no approved work stale; touches goes on a change to an item that work rests on');
  if (!input.kind) throw badRequest('a new item names its kind by its address (kind: shop/work); to change one, name it (item: VAN-12)');
  const kind = await kindToFile(ctx, p, input.kind);
  if (!kind) throw new HttpError(404, `no kind ${input.kind}; a kind is a document with a kind block (guide#kinds-and-items)`);
  // A new item an agent may not file is refused before its words are weighed: a better title would still be refused (VAN-3201). The store checks again as it lands.
  const actor = actorOf(p);
  if (actor.kind === 'agent' && !input.copied) await refuseAgentFiling(ctx.db, kind.id, actor);
  await judged(kind);
  if (p.module) {
    const app = await requireApp(ctx, p);
    if (!(await appKindIds(ctx.db, app)).includes(kind.id)) throw forbidden(`app ${app.name} works ${app.kinds.join(', ') || 'no kinds'}, not ${kind.address}`);
    if (input.asker && isRequest(kind.definition)) await requireFiles(ctx.db, p, kind.workspace_id, { asker: input.asker });
  } else {
    const ws = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === kind.workspace_id);
    if (ws?.role !== 'author' && !isRequest(kind.definition)) throw forbidden(`a new ${kind.address} item needs the author role in the space that holds the kind`);
    if (!ws) await requireFiles(ctx.db, p, kind.workspace_id);
    // A label map with nothing in it sets nothing, as the text write sends for a request with no labels.
    const set = (['labels', 'tags', 'parent', 'place', 'plan', 'owner', 'scope', 'delegate', 'revision', 'waits'] as const).filter((k) => input[k] !== undefined && !(k === 'labels' && !Object.keys(input.labels!).length));
    if (ws?.role !== 'author' && set.length) throw forbidden(`a ${kind.address} request is filed with its title and body; its ${set.join(', ')} are set in triage`);
  }
  if (!input.title?.trim()) throw badRequest('a new item needs a title');
  const def = kind.definition;
  if (input.body !== undefined && def.owner) throw badRequest(`${kind.address} items are kept by ${def.owner}; the hub holds no body for them, only their state`);
  if (input.edits) throw badRequest('a new item has no body to edit; send its body');
  if (input.body !== undefined && !input.copied) await provable(ctx, p, `a new ${kind.address} item`, '', input.body);
  const given = Object.fromEntries(Object.entries(checkLabels(def, input.labels ?? {})).filter((e): e is [string, LabelValue] => e[1] !== null));
  // A mirror says only what its tracker says; work a person or an import copies in is filled.
  const labels = input.copied ? withRequired(def, given) : given;
  if (!ctx.loose && !p.mirror) needsLabels(def, labels, `a new ${kind.address} item`);
  goalLabels(def, `a new ${kind.address} item`, labels);
  if (rootOf(def) === 'order' && !input.copied) throw badRequest(NO_NEW_ORDER);
  checkDates(def, labels);
  const parent = input.parent ? await parentLink(ctx, p, kind, input.parent, kind.workspace_id) : undefined;
  const waits = await findItems(ctx, p, input.waits ?? []);
  const members = await membersOf(ctx.db, p.orgId, def);
  const brought = isRequest(def) && input.ref && !p.module ? await intakeAsker(ctx, p.orgId, kind.workspace_id, input.ref) : undefined;
  const askerId = p.module ? (input.asker ?? null) : (brought ?? p.userId);
  const at = await defaultsFor(ctx.db, p.orgId, kind.workspace_id, input.scope ? await checkScope(ctx.db, p.orgId, input.scope) : null, askerId);
  const owner = input.owner && input.owner !== STEWARD ? await ownerOf(ctx.db, p, input.owner) : input.owner === null ? null : (rootOf(def) === 'plan' && !p.module ? { kind: 'user' as const, id: p.userId } : at.owner);
  const delegation = input.delegate !== undefined && input.delegate !== false ? await delegationOf(ctx.db, p, { key: `a new ${kind.address} item`, workspaceId: kind.workspace_id, owner }, input.delegate) : null;
  // A proposal's changes resolve against the plan now, or it is refused; it records the plan it was made against.
  const plan = isProposal(def) ? await planOfProposal(ctx, p, input.body ?? '') : undefined;
  const tagged = input.tags ? tagEvent([], checkTags(await spaceTags(ctx.db, kind.workspace_id), input.tags, [])) : undefined;
  const id = randomId();
  const made = await commit({ ctx, p, key, ...(input.copied ? { brought: true as const } : {}) }, undefined, async (tx) => {
    const { series, number, key: itemKey } = await mint(tx, kind);
    const bodyId = input.body !== undefined ? await saveBody(tx, p.orgId, id, input.body) : null;
    // Work its own team files is taken on by its filing (VAN-3214); what a tracker's mirror brings keeps the state its tracker gives it.
    const { state: start, tookOn } = startOf(def, !p.mirror && (await filedByTeam(tx, kind.workspace_id, askerId)));
    const placed = input.place && input.plan === undefined ? await placement(tx, kind, { id, key: itemKey }, input.place) : undefined;
    const events: { id: string; data: EventData }[] = [
      { id, data: { type: 'created', key: itemKey, number, series, kindId: kind.id, workspaceId: kind.workspace_id, ref: input.ref ?? null, title: input.title!.trim(), state: start.id, class: start.class, ...(tookOn ? { tookOn } : {}), askerId, ...(!p.module && p.agent && !brought ? { askerAgent: p.agent.id } : {}), labels, revision: input.revision ?? null, bodyId, owner, scope: at.scope } },
      ...(delegation ? [{ id, data: { type: 'delegated' as const, to: delegation } }] : []),
      ...(tagged ? [{ id, data: tagged }] : []),
      ...(parent ? [{ id, data: { type: 'linked' as const, rel: 'part-of' as const, target: parent } }] : []),
      ...waits.map((target) => ({ id, data: { type: 'linked' as const, rel: 'waits-on' as const, target } })),
      ...(placed ? placedEvents(id, placed) : []),
      ...(plan ? [{ id, data: await against(tx, plan) }] : []),
    ];
    const inPlan = await planned(tx, ctx, p, def, { id, key: itemKey, plan: null, workspaceId: kind.workspace_id, links: [] }, input, events);
    return { events, line: `created ${itemKey}: ${input.title!.trim()} (${start.text}${tookOn ? ', taken on by its filing' : ''})${placed ? `, placed ${placed.words}` : ''}${inPlan.map((w) => `, ${w}`).join('')}`, key: itemKey, named: (s) => namedBy(def, s, members) };
  });
  return afterWrite(ctx, p, made, input.labels, true);
}

async function change(ctx: AppContext, p: Principal, f: Found, input: PutInput, key: string | undefined): Promise<WriteAnswer> {
  if (input.waits) throw badRequest(`waits names what a new item waits on as it is made; link ${f.item.key} to more with a waits-on link`);
  // The owner delegates what they answer for, whether or not they write its workspace.
  if (!(onlyDelegates(input) && isOwner(f.item.owner, p))) requireAuthor(f);
  const def = f.kind.definition;
  if ((input.body !== undefined || input.edits) && def.owner) throw badRequest(`${f.item.key} is kept by ${def.owner}; the hub holds no body for it`);
  if (input.body !== undefined && input.edits) throw badRequest('send the body or edits to it, not both');
  if (!input.copied && (input.body !== undefined || input.edits)) {
    const now = (await bodyOf(ctx, f.item)) ?? '';
    await provable(ctx, p, f.item.key, now, input.edits ? editBody(f.item.key, now, input.edits) : input.body!);
  }
  const labels = checkLabels(def, input.labels ?? {});
  const parent = input.parent !== undefined ? await parentLink(ctx, p, f.kind, input.parent, f.item.workspaceId, f.item) : undefined;
  const members = await membersOf(ctx.db, p.orgId, def);
  const owner = input.owner === undefined ? undefined : input.owner === null ? null : input.owner === STEWARD ? await scopeSteward(ctx, p, f) : await ownerOf(ctx.db, p, input.owner);
  const scope = input.scope === undefined ? undefined : input.scope === null ? null : await checkScope(ctx.db, p.orgId, input.scope);
  const tagList = input.tags ? await spaceTags(ctx.db, f.item.workspaceId) : undefined;
  let plan: string[] | undefined;
  if (isProposal(def) && (input.body !== undefined || input.edits)) {
    if (f.item.class !== 'not-started') throw badRequest(`${f.item.key} is ${f.item.state}; a decided proposal keeps its changes, so propose again`);
    const now = f.item.bodyId ? ((await maybe<{ text: string }>(ctx.db, 'select text from item_bodies where id = $1', [f.item.bodyId]))?.text ?? '') : '';
    plan = await planOfProposal(ctx, p, input.edits ? editBody(f.item.key, now, input.edits) : input.body!);
  }
  return commit({ ctx, p, key, ...(input.copied ? { brought: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const set: { title?: string; labels?: Record<string, LabelValue | null>; revision?: string; bodyId?: string } = {};
    if (input.title !== undefined && input.title.trim() !== s.title) set.title = input.title.trim();
    const changedLabels = Object.fromEntries(Object.entries(labels).filter(([k, v]) => (v === null ? s.labels[k] !== undefined : s.labels[k] !== v)));
    goalLabels(def, s.key, changedLabels);
    if (Object.keys(changedLabels).length) set.labels = changedLabels;
    if (input.revision !== undefined && input.revision !== s.revision) set.revision = input.revision;
    if (input.body !== undefined || input.edits) {
      const current = (s.bodyId ? (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text : undefined) ?? '';
      const next = input.edits ? editBody(s.key, current, input.edits) : input.body!;
      if (current !== next) set.bodyId = await saveBody(tx, p.orgId, s.id, next);
    }
    const events: Pending[] = [];
    if (Object.keys(set).length) events.push({ id: s.id, data: { type: 'changed', ...set } });
    const tagged = tagList && tagEvent(s.tags, checkTags(tagList, input.tags, s.tags));
    if (tagged) events.push({ id: s.id, data: tagged });
    if (plan && set.bodyId) events.push({ id: s.id, data: await against(tx, plan) });
    const who = ownership(s, owner, scope, input.delegate === undefined ? undefined : await delegationOf(tx, p, { key: s.key, workspaceId: s.workspaceId, owner: owner === undefined ? s.owner : owner }, input.delegate), onlyDelegates(input));
    events.push(...who.events);
    const oldParent = s.links.find((l) => l.rel === 'part-of')?.target;
    if (parent !== undefined && parent !== oldParent) {
      if (oldParent) events.push({ id: s.id, data: { type: 'unlinked', rel: 'part-of', target: oldParent } });
      events.push({ id: s.id, data: { type: 'linked', rel: 'part-of', target: parent } });
    }
    const after = mergeLabels(s.labels, set.labels ?? {});
    if (set.labels) checkDates(def, after);
    const placed = input.place && input.plan === undefined ? await placement(tx, f.kind, s, input.place) : undefined;
    if (placed) events.push(...placedEvents(s.id, placed));
    const inPlan = await planned(tx, ctx, p, def, s, input, events);
    const what = [...Object.keys(set).map((k) => (k === 'bodyId' ? 'body' : k)), ...(tagged ? ['tags'] : []), ...who.what, ...(parent !== undefined && parent !== oldParent ? ['parent'] : []), ...(placed ? [`placed ${placed.words}`] : []), ...inPlan];
    return { events, line: what.length ? `saved ${s.key} (${what.join(', ')})` : `unchanged: ${s.key}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** The plan a proposal is made against: each item it changes, at the position of its last event now. */
export async function against(tx: Db, ids: readonly string[]): Promise<EventData> {
  const items: Record<string, number> = {};
  for (const id of ids) items[id] = (await stateById(tx, id))?.position ?? 0;
  return { type: 'against', items };
}

/** Labels as they stand once a change lands: a null takes one away. */
function mergeLabels(before: Readonly<Record<string, LabelValue>>, change: Readonly<Record<string, LabelValue | null>>): Record<string, LabelValue> {
  const out: Record<string, LabelValue> = { ...before };
  for (const [k, v] of Object.entries(change)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** The events a placement makes: a rank for each unranked item shown before it, then the item's own. */
export function placedEvents(id: string, p: Placement): { id: string; data: EventData }[] {
  return [...p.peers.map((x) => ({ id: x.id, data: { type: 'placed' as const, rank: x.rank } })), { id, data: { type: 'placed', rank: p.rank } }];
}

/** Keeps a new body for an item, and the records it cites in the citation index (VAN-0025). */
export async function saveBody(tx: Db, orgId: string, itemId: string, text: string): Promise<string> {
  const id = randomId();
  await tx.query('insert into item_bodies (id, item_id, text) values ($1, $2, $3)', [id, itemId, text]);
  await indexItem(tx, orgId, itemId, id, text);
  return id;
}

/** The parent an item may be part of: a kind that lists this kind among its parts. */
async function parentLink(ctx: AppContext, p: Principal, kind: KindRow, parent: string, workspaceId: string, child?: { readonly id: string; readonly key: string }): Promise<string> {
  const f = await findItem(ctx, p, parent);
  if (child) await refuseLoop(ctx, child, f);
  if (goalUnderGoal(kind, f.kind)) await refuseContributor(ctx.db, workspaceId, f.kind, f.item.key);
  refuseNotPart(kind, f.kind, f.item.key);
  return f.item.id;
}

export type { MoveInput } from './move-shape.ts';

/** Moves an item to another state through the gate. A refusal names the moves open instead. */
export async function move(ctx: AppContext, p: Principal, ref: string, input: MoveInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  if (input.note !== undefined && input.note.length > NOTE_MAX) throw badRequest(tooLong('note', input.note.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  // A move named in the agent's own word (start, doing) is the one open move it fits.
  input = { ...input, to: meantState(def, f.item, f.caller, members, input.to) };
  // A proposal's move to a done state accepts it: its changes land with the move, in one act.
  if (isProposal(def) && (input.accept !== undefined || (input.to && classOf(def, input.to) === 'done'))) {
    if (input.on !== undefined) throw badRequest('accepting a proposal takes no day (on); only a report-done move says when the work was done');
    return acceptProposal(ctx, p, f, input, key);
  }
  if (input.accept !== undefined) throw badRequest(`${f.item.key} is not a proposal; accept answers a proposal`);
  const ground = await groundOf(ctx, f.item);
  const sends = await sending(ctx, p, f, input.to);
  const read = isProposal(def) ? await checkedEvent(ctx, p, blockIn((await bodyOf(ctx, f.item)) ?? ''), f.item.id) : [];
  const moved = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (s.state === input.to) return { events: [], line: `unchanged: ${s.key} is already ${input.to}`, key: s.key, named: (x) => namedBy(def, x, members) };
    await refuseFenced(tx, p, s);
    const gate = checkMove(def, s, input.to, f.caller, members, { ...input, ground });
    if (!gate.ok) throw new HttpError(409, `${s.key} did not move: ${gate.why}`, { open: gate.open, say: gate.say });
    if (rootOf(def) === 'plan' && classOf(def, input.to) === 'done') await refuseOpenClose(tx, s);
    const data: EventData = { type: 'moved', from: s.state, to: input.to, class: classOf(def, input.to)!, ...(input.note?.trim() ? { note: input.note.trim() } : {}), ...(input.revision ? { revision: input.revision } : {}), ...(input.on !== undefined ? { on: input.on } : {}), ...(attests(def, gate.move) ? { submits: { userId: p.userId, agentId: p.agent?.id ?? null } } : {}), ...(classOf(def, input.to) === 'done' ? { grade: gradeOfMove(gate.move) } : {}), ...(gate.move.approval ? { pin: await pinOf(tx, p.orgId, s) } : {}), ...(isProofClose(gate.move) ? { onProof: gate.move.onProof } : {}), ...(ground.open.length && passes(def, gate.move) ? { open: ground.open } : {}) };
    const graded = data.type === 'moved' && data.grade ? `, done, ${data.grade}` : '';
    const takes = await takeOn(tx, p, def, s, input.to);
    const taken = takes.length ? `; ${takes[0]!.type === 'held' ? 'you hold it' : 'your run claims it'} while you work it` : '';
    const sent = await sentWith(tx, sends, s.id);
    const shown = await landPictures(tx, s.id, input.pictures ?? []);
    return { events: [{ id: s.id, data }, ...shown.map((x) => ({ id: s.id, data: x })), ...takes.map((x) => ({ id: s.id, data: x })), ...sent.events, ...(gate.move.label === 'decline' ? read : [])], line: `${s.key} moved ${s.state} → ${input.to} (${gate.move.label ?? 'move'})${input.on !== undefined ? `, done on ${input.on}, attested` : graded}${taken}${sent.line}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  return withFreed(ctx, p, f.item.id, moved);
}

/** The owner `owner: steward` names: the steward of the scope the item serves (VAN-3024). */
const STEWARD = 'steward';

async function scopeSteward(ctx: AppContext, p: Principal, f: Found): Promise<Owner> {
  const at = await defaultsFor(ctx.db, p.orgId, f.kind.workspace_id, f.item.scope);
  if (!at.scope) throw badRequest(`${f.item.key} serves no scope, so it has no steward; name an owner as me, an email, or team:<slug>`);
  if (!at.steward) throw badRequest(`the steward of ${at.scope} names nobody on the hub; vantage_outline scopes/${at.scope} shows who the tree names`);
  return at.steward;
}

/** Who a hold or release names: `me`, or a person by an address of theirs. */
async function personOf(ctx: AppContext, p: Principal, who: string | undefined): Promise<string> {
  if (!who || who === 'me') return p.userId;
  const id = await personByAddress(ctx.db, p.orgId, who);
  if (!id) throw new HttpError(404, `no person ${who} in this organization`);
  return id;
}

export async function hold(ctx: AppContext, p: Principal, ref: string, person: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'holding an item');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const userId = await personOf(ctx, p, person);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const name = userId === p.userId ? 'you' : person!;
    if (s.holders.includes(userId)) return { events: [], line: `unchanged: ${name} already hold ${s.key}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    return { events: [{ id: s.id, data: { type: 'held', userId } }], line: `${s.key} is held by ${name}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}

export async function release(ctx: AppContext, p: Principal, ref: string, person: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  const userId = await personOf(ctx, p, person);
  if (userId !== p.userId) requireAuthor(f);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const out = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const name = userId === p.userId ? 'you' : person!;
    if (!s.holders.includes(userId)) return { events: [], line: `unchanged: ${name} do not hold ${s.key}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    // A person who lets go of an agent's claim stops its run (VAN-3080): its next write to the item is refused.
    const how = releaseHow(s.claim, p, userId);
    return { events: [{ id: s.id, data: { type: 'released', userId, ...(how ? { how } : {}), ...(how === 'stopped' ? { run: s.claim!.run } : {}) } }], line: how === 'stopped' ? `${s.key}: the run of ${await holderLabel(_tx, s.claim!)} is stopped, and the item is free` : `${s.key} is released by ${name}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
  // Letting go of shipped work nobody reported done leaves it short of shipped for good; the one letting go hears it now (VAN-3071).
  return out.status === 'done' ? { ...out, line: `${out.line}${await orphanHint(ctx.db, f.item.id, out.key)}` } : out;
}

/**
 * Watches an item to hear about it without holding it (VAN-6001), or stops:
 * a person watches for themselves, and an agent watches for its person.
 * Anyone who may see the item may watch it.
 */
export async function watch(ctx: AppContext, p: Principal, ref: string, on: boolean, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'watching an item');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(f.kind.definition, x, members);
    const watching = s.watchers.includes(p.userId);
    if (watching === on) return { events: [], line: `unchanged: you ${on ? 'already watch' : 'do not watch'} ${s.key}`, key: s.key, named };
    return { events: [{ id: s.id, data: { type: on ? 'watched' : 'unwatched', userId: p.userId } }], line: on ? `you watch ${s.key}; you hear what the people it names hear` : `you no longer watch ${s.key}`, key: s.key, named };
  });
}

/**
 * A note, and where it came from when another place wrote it: a link
 * (VAN-3085). `to` addresses it to a run (VAN-3065): `run` for the run
 * working the item now, or for its next round when none works it, or one
 * run by id. It lands on the item as any note does, and the broker carries
 * its addressee to the runtime.
 */
export async function note(ctx: AppContext, p: Principal, ref: string, text: string, key: string | undefined, from?: string, to?: string, dayOwn = false): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthorOrAsker(f);
  const t = text.trim();
  if (!t) throw badRequest('a note has text');
  if (t.length > NOTE_MAX) throw badRequest(tooLong('note', t.length, `a note is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  if (from !== undefined && !/^https?:\/\/\S{1,2000}$/.test(from)) throw badRequest('from is the link to where the note came from, an http or https URL');
  // A journal day that names a goal by key notes it itself; no other note from that day replaces its lines (VAN-3085).
  if (from && !dayOwn && rootOf(f.kind.definition) === 'goal' && (await dayNames(ctx, p.orgId, from, f.item.key))) return { status: 'unchanged', line: `${f.item.key}: the day names it by key, so its own note stands; nothing noted`, key: f.item.key };
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  if (to !== undefined && !/^[\w:.-]{1,120}$/.test(to)) throw badRequest('to is run, for the run working the item or its next round, or a run by its id');
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    // The run a note to `run` reaches: the one a runtime reports at work, else the one whose claim holds, else the next round.
    const held = before!.claim && Date.parse(before!.claim.until) > Date.now() ? before!.claim.run : undefined;
    const run = to === 'run' ? (working(before!.live) ? before!.live.run : (held ?? NEXT_ROUND)) : to;
    const said = run === undefined ? '' : run === NEXT_ROUND ? ', for the next round' : `, to run ${run}`;
    return { events: [{ id: before!.id, data: { type: 'noted', text: t, ...(from ? { from } : {}), ...(run ? { to: run } : {}) } }], line: `noted on ${before!.key}${said}${from ? `, from ${from}` : ''}`, key: before!.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}

export { link } from './link-write.ts';
export { attach, FILE_MAX } from './attach-write.ts';

/** A kind's name as an owner's key carries it: an address as it stands, a code in upper case. */
const ownerKind = (kind: string): string => (kind.includes('/') ? kind.toLowerCase() : kind.toUpperCase());
