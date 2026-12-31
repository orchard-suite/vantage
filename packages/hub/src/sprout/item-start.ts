/**
 * Start, from an item's page (ORC-0077 points 1, 4, 10, 11): a run on an
 * item is a conversation whose first message is its item. Its person picks
 * the agent and where it runs, as on their own machine: an agent template
 * they may use, on the shared host, or a machine of their own. With no
 * pick, it runs on the machine its person runs their conversations on
 * first, while the hub reaches it; else its space's default builder says
 * the template, or its kind does where no builder is declared for it, else the estate's template for a
 * conversation that names none. The run acts
 * from go: the hub sends its first message, and nothing waits on the
 * person. The press gives the item its go (VAN-3211): who started it, when,
 * and from which conversation, which builds it, so its news never wakes it
 * and the check starts no second builder beside it. Whoever changes or owns
 * the item and may not start builders in its space asks with the same
 * press: it waits for a yes, and no conversation opens (VAN-2045).
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { overrides } from '../roles.ts';
import { badRequest, forbidden, type HttpError } from '../http.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { endConversation } from './end-conversation.ts';
import { everRan, runOf } from './on-item.ts';
import { renewIfSpent } from './run-budget.ts';
import { placeNamed, placesFor, templateOf, type StartNames, type StartPick, type StartPlaces } from './start-places.ts';
import { shedEntries } from '../toolshed/handed.ts';
import { carryOn, startConversation } from './start.ts';
import { ownConversation, type ConversationRow, type Owner } from './store.ts';
import { actorOf, put, type WriteAnswer } from '../tracking/write.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { MACHINE } from '../tracking/go.ts';
import { giveGo, markStarted } from '../tracking/go-give.ts';
import { requireFree } from '../tracking/lock.ts';
import { refuseStart } from '../tracking/seen.ts';
import { planOfStart } from '../tracking/start.ts';
import { wakeNow } from '../tracking/wake.ts';
import { mayStart, noStart, whoStarts } from '../starters.ts';
import { asksWho, startOf } from '../tracking/start-asks.ts';

/** A conversation about the item, the reader's own or, for an admin of its space, another person's run of it. Its page opens it in Sprout, live (ORC-0077 point 12). */
export interface ItemRun {
  readonly id: string;
  readonly title: string;
  readonly state: 'working' | 'waiting' | 'done' | 'failed';
}

/** What Start offers on an item's page: every place the run may go, the one it takes with no pick, why there is none when there is none, and the reader's own conversations about it. */
export interface StartOffer {
  readonly picks: readonly StartPick[];
  /** The reader's conversations about the item, newest first. */
  readonly runs?: readonly ItemRun[];
  /** The pick a press with no choice takes. */
  readonly default?: StartPick;
  /** Why Start offers nothing here. */
  readonly says?: string;
}

/** Why the reader may not start the item now, if they may not: it is closed, read only here, or in a space they may neither start builders in nor ask to (VAN-2045). */
async function barred(ctx: AppContext, p: Principal, f: Found): Promise<HttpError | undefined> {
  const s = f.item;
  if (s.class === 'done' || s.class === 'parked') return badRequest(`${s.key} is closed`);
  if (!(await startOf(ctx, p, f))) return forbidden(noStart(s.key, (await whoStarts(ctx.db, [s.workspaceId])).get(s.workspaceId)));
  if (f.locked || f.managed || f.bundled) return badRequest(`${s.key} is read only here`);
  return undefined;
}

/** Every place the reader's run of the item may go (start-places.ts). */
const picksFor = async (ctx: AppContext, p: Principal, f: Found): Promise<StartPlaces> => placesFor(ctx.db, p, { workspaceId: f.item.workspaceId, named: f.kind.definition.template }, await shedEntries(ctx, p.orgId));

/** How many of the reader's conversations about an item its page lists. */
const RUNS_SHOWN = 5;

/** The reader's own conversations about the item, newest first; for an admin of its space, every person's run of it too (ORC-0077 point 12). One statement: the page reads it beside everything else. */
async function runsOf(ctx: AppContext, p: Principal, f: Found): Promise<ItemRun[]> {
  return ctx.db.query<ItemRun>(
    `select c.id, c.title, c.state from workspaces w join sprout_conversations c on c.org_id = $1 and c.item_id = $4
      where w.id = $3
        and (c.user_id = $2 or ($5 and (w.owner_user_id = $2 or $6) and c.host is not null and c.works = 'start'))
      order by c.created_at desc limit ${RUNS_SHOWN}`,
    [p.orgId, p.userId, f.item.workspaceId, f.item.id, !p.viewAs, overrides(p)],
  );
}

/** What Start offers the reader on the item's page, with their conversations about it; none when they may neither start it nor have one. */
export async function startOffer(ctx: AppContext, p: Principal, f: Found): Promise<StartOffer | undefined> {
  if (p.module) return undefined;
  const runs = await runsOf(ctx, p, f);
  if (await barred(ctx, p, f)) return runs.length ? { picks: [], runs } : undefined;
  const { held: _held, builders: _builders, ...offer } = await picksFor(ctx, p, f);
  return { ...offer, ...(runs.length ? { runs } : {}) };
}

/** The reader's run of the item, if it has one: Explain asks its agent (ORC-0077 point 12). */
export async function runOnItem(ctx: AppContext, p: Principal, f: Found): Promise<ConversationRow | undefined> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const r = await runOf(ctx.db, o, f.item.id);
  return r ? ownConversation(ctx.db, o, r.id) : undefined;
}

/** What a place is called where one name says it: the builder on the shared host, the template, or the machine. */
const pickName = (x: StartPick): string => (x.template ? (x.builder ?? x.template) : x.host);
/** The same of a run that is open. */
const ranOn = (c: Pick<ConversationRow, 'host' | 'template' | 'builder'>): string => c.builder ?? templateOf(c) ?? c.host ?? MACHINE;

/** What a start of an item came to: the conversation its run is, or, with no `row`, the yes it waits for. */
export interface ItemStarted {
  readonly row?: ConversationRow;
  readonly started: boolean;
  readonly resumed?: true;
  /** Whoever was asked for a yes. */
  readonly asked?: string;
  readonly line: string;
}

/**
 * Starts a run on the item for whoever may start builders in its space: a conversation about it, on the
 * place picked, else the default, whose first message the hub sends. The
 * item has one run: one whose turn runs, or that waits on its person's
 * reply, is answered as it stands, and one that rests between turns is
 * woken where it is, unless the start names another place: then that run is
 * ended and the item's run opens there. One that never ran a turn has
 * nothing to go on with, so its person's press (`press`) ends it and opens a
 * fresh run where it was; any other start leaves it to open. So a start is never a second run and never nothing.
 */
export async function startOnItem(ctx: AppContext, p: Principal, ref: string, pick: StartNames & { readonly checked?: true; readonly press?: true }): Promise<ItemStarted> {
  const f = await findItem(ctx, p, ref);
  await refuseStart(ctx.db, p, actorOf(p), f.item);
  const why = await barred(ctx, p, f);
  if (why) throw why;
  await requireFree(ctx.db, p, f.item);
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const running = await runOf(ctx.db, o, f.item.id);
  // One with a message in line goes on by itself: the hub sends it no second.
  const rests = (running?.state === 'done' || running?.state === 'failed') && !(await maybe(ctx.db, "select 1 from sprout_queue where conversation_id = $1 and state in ('queued', 'taken') limit 1", [running.id]));
  // The check asks the right itself, over what it is about to start.
  if (!pick.checked && (!running || rests) && !(await mayStart(ctx.db, p.userId, f.item.workspaceId))) return askToStart(ctx, p, f, pick);
  // A start that names another place moves the item there: the run that rests is ended, and a new one opens on the place named. With no pick, or a machine the check picked, it goes on where it is.
  // One that never ran a turn is ended for a fresh one, on a press of Start alone: the hub's own starts come by themselves, and would end a run that still opens.
  const fresh = running !== undefined && pick.press === true && !(await everRan(ctx.db, running.id));
  const now = running && (rests || fresh) ? await ownConversation(ctx.db, o, running.id) : undefined;
  const moves = now !== undefined && ((pick.template !== undefined ? templateOf(now) !== pick.template : pick.host !== undefined && !pick.checked && now.host !== pick.host) || (pick.builder !== undefined && !pick.checked && now.builder !== pick.builder));
  if (running && !moves && !fresh) {
    // The start is the person's word that it goes on, so a run that spent its budget has the same again.
    if (rests) await renewIfSpent(ctx.db, f.item.id);
    // A wake that is due is the message it goes on with; only a run with none due is told to carry on.
    const due = rests && (await wakeNow(ctx, f.item.id))?.chat === running.id;
    const { row, woken } = rests && !due ? await carryOn(ctx, o, running.id, f.item) : { row: await ownConversation(ctx.db, o, running.id), woken: due };
    if (woken) ctx.log.info('sprout.item.resumed', { item: f.item.key, conversationId: row.id });
    return { row, started: false, ...(woken ? { resumed: true as const } : {}), line: `${f.item.key} ${woken ? 'carries on' : 'runs already'} on ${ranOn(row)}, in ${row.title || row.id}` };
  }
  const offer = await picksFor(ctx, p, f);
  const asked = pick.host !== undefined || pick.template !== undefined || pick.builder !== undefined;
  // The builder a go was given for may have left its space since: the check's start goes on where it was to run, and says so.
  const place = asked ? placeNamed(offer, pick) : undefined;
  const left = asked && !place && pick.checked && pick.builder ? pick.builder : undefined;
  if (left) ctx.log.warn('sprout.item.builder.left', { item: f.item.key, builder: left, takes: offer.builders.map((b) => b.name) });
  const at = asked ? (left ? placeNamed(offer, { ...pick, builder: undefined }) : place) : (now && placeNamed(offer, { host: now.host ?? undefined, template: templateOf(now), builder: now.builder ?? undefined })) ?? offer.default;
  if (!at) {
    const open = offer.picks.map(pickName).join(', ');
    throw badRequest(asked ? `${pick.builder ?? pick.template ?? pick.host} is not a place ${f.item.key} may run for you; ${open ? `it may run on ${open}` : offer.says ?? 'it may run nowhere'}` : (offer.says ?? `${f.item.key} may run nowhere for you`));
  }
  if (now) {
    await endConversation(ctx, o.orgId, { id: now.id, user_id: o.userId, turn: null });
    ctx.log.info(fresh ? 'sprout.item.fresh' : 'sprout.item.moved', { item: f.item.key, conversationId: now.id, from: ranOn(now), to: pickName(at) });
  }
  const template = offer.held.find((t) => t.name === at.template);
  const { row, again } = await startConversation(ctx, p, o, { about: { item: f.item.key, start: true }, host: at.host, ...(template ? { template } : {}), builder: at.builder });
  if (again) return { row, started: false, line: `${f.item.key} runs already on ${ranOn(row)}, in ${row.title || row.id}` };
  // The check of started work starts an item that holds its go already, and marks the start itself.
  const plan = pick.checked ? undefined : await planOfStart(ctx.db, f.item);
  if (!pick.checked) await itemTransaction(ctx.db, async (tx) => {
    await giveGo(tx, p.orgId, f.item.id, { by: p.userId, from: `sprout:${row.id}`, handed: true, ...(plan ? { plan } : {}), seat: at.template ?? MACHINE, ...(at.builder ? { builder: at.builder } : {}) }, actorOf(p));
    await markStarted(tx, p.orgId, f.item.id, `${f.item.key} (${f.item.title}) starts in its own conversation.`);
  });
  ctx.log.info('sprout.item.started', { item: f.item.key, conversationId: row.id, host: at.host, ...(at.template ? { template: at.template } : {}), ...(at.builder ? { builder: at.builder } : {}), picked: asked });
  return { row, started: true, line: `${f.item.key} runs on ${at.title}` };
}

/** The ask an owner's press makes where they may not start builders: the item gets their go, and the check asks whoever may say yes. */
async function askToStart(ctx: AppContext, p: Principal, f: Found, pick: StartNames): Promise<ItemStarted> {
  const who = await asksWho(ctx, f.item.workspaceId);
  const line = `${f.item.key} waits for a yes from ${who}, who may start builders in its space`;
  if (f.item.go?.held === 'right' && f.item.go.by === p.userId) return { started: false, asked: who, line };
  const plan = await planOfStart(ctx.db, f.item);
  // A builder named alone runs where a yes will start it, so its place is worked out as it is asked for.
  const at = pick.builder !== undefined ? placeNamed(await picksFor(ctx, p, f), pick) : undefined;
  const seat = pick.template ?? at?.template ?? (pick.host === undefined && !at ? undefined : MACHINE);
  await itemTransaction(ctx.db, (tx) => giveGo(tx, p.orgId, f.item.id, { by: p.userId, ...(plan ? { plan } : {}), ...(seat ? { seat } : {}), ...(at?.builder ? { builder: at.builder } : {}) }, actorOf(p)));
  ctx.log.info('sprout.item.asked', { item: f.item.key });
  return { started: false, asked: who, line };
}

/** What `<KEY>#templates` reads: every place a run of the item may go for the reader, the one a start with no pick takes, and the action that starts one (ORC-0077 point 10). */
export async function startText(ctx: AppContext, p: Principal, ref: string): Promise<string> {
  const f = await findItem(ctx, p, ref);
  const key = f.item.key;
  const why = await barred(ctx, p, f);
  if (why) return `${key} agent templates: none to start here, ${why.message}`;
  const { picks, default: first, says } = await picksFor(ctx, p, f);
  if (!picks.length) return `${key} agent templates: none. ${says ?? ''}`.trim();
  const yes = (await mayStart(ctx.db, p.userId, f.item.workspaceId)) ? undefined : await asksWho(ctx, f.item.workspaceId);
  const isFirst = (x: StartPick): boolean => first !== undefined && x.host === first.host && x.template === first.template && x.builder === first.builder;
  const rows = picks.map((x) => `  ${pickName(x)}  ${x.title}${!x.template && x.builder ? `, as ${x.builder}` : ''}${isFirst(x) ? '  (the default)' : ''}`);
  return [`${key} builders, agent templates, and machines: ${picks.length} may run it for you`, ...rows, ...(says ? [says] : []), ...(yes ? [`a start of yours waits for a yes from ${yes}, who may start builders in its space (guide#who-may-start-builders)`] : []), `start a run on one: {"item": "${key}", "delegate": "<name>"}, or POST /api/v1/items/${key}/start; with no name it runs on the default`].join('\n');
}

/**
 * Delegates an item to the agent a name means. A builder of its space, or
 * a template, is the agent (ORC-0077 point 10): a name the reader may start
 * the item on starts a run of it there, as Start on its page does. Any other name is an agent here,
 * by its id or by its name among the person's own.
 */
export async function delegateTo(ctx: AppContext, p: Principal, ref: string, to: string, key: string | undefined): Promise<WriteAnswer> {
  if (!to.startsWith('agt_')) {
    const f = await findItem(ctx, p, ref);
    const offer = (await barred(ctx, p, f)) ? undefined : await picksFor(ctx, p, f);
    const named = offer && [{ builder: to }, { template: to }].find((n) => placeNamed(offer, n));
    if (named) {
      const r = await startOnItem(ctx, p, f.item.key, named);
      return { status: r.started || r.resumed || r.asked ? 'done' : 'unchanged', line: r.line, key: f.item.key };
    }
  }
  return put(ctx, p, { item: ref, delegate: to }, key);
}
