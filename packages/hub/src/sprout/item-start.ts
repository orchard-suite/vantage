/**
 * Start, from an item's page (ORC-0077 points 1, 4, 10, 11): a run on an
 * item is a conversation whose first message is its item. Its person picks
 * the agent and where it runs, as on their own machine: an agent template
 * they may use, on the shared host, or a machine of their own. With no
 * pick, it runs on the machine its person runs their conversations on
 * first, while the hub reaches it; else the item's kind names the
 * program's default template, else the estate's template for a
 * conversation that names none. The run acts
 * from go: the hub sends its first message, and nothing waits on the
 * person. The press gives the item its go (VAN-3211): who started it, when,
 * and from which conversation, which builds it, so its news never wakes it
 * and the check starts no second builder beside it. Whoever changes or owns
 * the item and may not start builders in its space asks with the same
 * press: it waits for a yes, and no conversation opens (VAN-2045).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { overrides } from '../roles.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, type HttpError } from '../http.ts';
import { NONE_TOLD } from '../templates/store.ts';
import { agentsFor, type Usable } from '../templates/usable.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { onItem, type OnItem } from './on-item.ts';
import { hostsOf, SHARED_HOST, sharedHost } from './hosts.ts';
import { readPrefs } from '../prefs/repo.ts';
import { carryOn, startConversation } from './start.ts';
import { sproutSettings } from './settings.ts';
import { ownConversation, type ConversationRow, type Owner } from './store.ts';
import { actorOf, put, type WriteAnswer } from '../tracking/write.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { giveGo, markStarted } from '../tracking/go-give.ts';
import { requireFree } from '../tracking/lock.ts';
import { planOfStart } from '../tracking/start.ts';
import { mayStart, noStart, whoStarts } from '../starters.ts';
import { asksWho, startOf } from '../tracking/start-asks.ts';

/** One place a run may go: an agent template on the shared host, or a machine of the person's own with the agent it has. */
export interface StartPick {
  /** `sandbox`, or the machine's name. */
  readonly host: string;
  /** The template, on the shared host. */
  readonly template?: string;
  /** How a person reads it: the template's title, or the machine. */
  readonly title: string;
}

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

/** Every place the reader's run may go, and the default: the machine they run their conversations on first, while the hub reaches it; else the kind's template on the shared host, else the estate's template for a conversation that names none, else the first machine of theirs; never a template only because it comes first. While the runtime has not said which agents it runs, a kind that names a template the reader may not use has no default: a press would run it somewhere its owner did not pick. `held` is each agent they may use. */
async function picksFor(ctx: AppContext, p: Principal, f: Found): Promise<StartOffer & { readonly held: readonly Usable[] }> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const shared = await sharedHost(ctx.db, p.orgId);
  const [{ told, usable: held }, hosts, prefs] = await Promise.all([shared ? agentsFor(ctx, p, f.kind.definition.template) : { told: true, usable: [] }, hostsOf(ctx.db, o), readPrefs(ctx.db, p.userId)]);
  const templates: StartPick[] = held.map((t) => ({ host: SHARED_HOST, template: t.name, title: t.title }));
  const machines: StartPick[] = hosts.map((h) => ({ host: h.machine, title: `Your machine, ${h.machine}${h.agent ? ` (${h.agent})` : ''}` }));
  const picks = [...templates, ...machines];
  const named = f.kind.definition.template;
  // The runtime has told of no agents, and none the hub knows by name is the one this item asks for.
  const untold = !told && !templates.some((t) => !named || t.template === named);
  const estate = shared ? (await sproutSettings(ctx.db, p.orgId)).hostTemplate : undefined;
  // The machine its person runs their conversations on first, while the hub reaches it, comes before any template.
  const first = hosts.some((h) => h.here && h.machine === prefs['sprout.host']) ? machines.find((m) => m.host === prefs['sprout.host']) : undefined;
  const preferred = first ?? (untold && named ? undefined : (named ? templates.find((t) => t.template === named) : undefined) ?? (estate ? templates.find((t) => t.template === estate) : undefined) ?? machines[0]);
  const says = untold
    ? `There is no agent to start on yet: ${NONE_TOLD}.`
    : !picks.length
    ? shared
      ? 'No agent is yours to use, and you named no machine of your own as a host.'
      : 'This hub runs no shared host, and you named no machine of your own as a host.'
    : named && !templates.some((t) => t.template === named)
      ? `This kind of item runs on ${named} by default, which is not yours to use here; an admin of the hub gives it.`
      : !preferred
        ? 'Pick where it runs: its kind names no agent template, and the estate names none for a conversation.'
        : undefined;
  return { picks, held, ...(preferred ? { default: preferred } : {}), ...(says ? { says } : {}) };
}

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
  const { held: _held, ...offer } = await picksFor(ctx, p, f);
  return { ...offer, ...(runs.length ? { runs } : {}) };
}

/** The run of this item its person started, while it is the item's run (VAN-5085): a second press answers it, or wakes it where it rests, and never starts another. */
async function working(ctx: AppContext, o: Owner, itemId: string): Promise<OnItem | undefined> {
  const on = (await onItem(ctx.db, o.orgId, itemId)).find((c) => c.userId === o.userId && c.works === 'start');
  if (on) return on;
  // One whose turn was cut off after it worked knows what it did: it goes on in its own conversation. One that failed before it did a thing is no run, and the start opens a new one.
  const cut = await maybe<{ id: string; created_at: Date }>(
    ctx.db,
    `select c.id, c.created_at from sprout_conversations c where c.org_id = $1 and c.item_id = $2 and c.user_id = $3 and c.works = 'start' and c.settled_at is null and c.state = 'failed'
        and exists (select 1 from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'tool.started') order by c.created_at desc limit 1`,
    [o.orgId, itemId, o.userId],
  );
  return cut ? { id: cut.id, itemId, userId: o.userId, works: 'start', state: 'failed', since: new Date(cut.created_at).toISOString() } : undefined;
}

/** The reader's run of the item, if it has one: Explain asks its agent (ORC-0077 point 12). */
export async function runOnItem(ctx: AppContext, p: Principal, f: Found): Promise<ConversationRow | undefined> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const r = await working(ctx, o, f.item.id);
  return r ? ownConversation(ctx.db, o, r.id) : undefined;
}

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
 * woken where it is, so a start is never a second run and never nothing.
 */
export async function startOnItem(ctx: AppContext, p: Principal, ref: string, pick: { readonly host?: string | undefined; readonly template?: string | undefined; readonly checked?: true }): Promise<ItemStarted> {
  const f = await findItem(ctx, p, ref);
  const why = await barred(ctx, p, f);
  if (why) throw why;
  await requireFree(ctx.db, p, f.item);
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const running = await working(ctx, o, f.item.id);
  const rests = running?.state === 'done' || running?.state === 'failed';
  // The check asks the right itself, over what it is about to start.
  if (!pick.checked && (!running || rests) && !(await mayStart(ctx.db, p.userId, f.item.workspaceId))) return askToStart(ctx, p, f, pick.template);
  if (running) {
    const row = rests ? await carryOn(ctx, o, running.id, f.item) : await ownConversation(ctx.db, o, running.id);
    if (rests) ctx.log.info('sprout.item.resumed', { item: f.item.key, conversationId: row.id });
    return { row, started: false, ...(rests ? { resumed: true as const } : {}), line: `${f.item.key} ${rests ? 'carries on' : 'runs already'} in ${row.title || row.id}` };
  }
  const offer = await picksFor(ctx, p, f);
  const asked = pick.host !== undefined || pick.template !== undefined;
  const at = asked ? offer.picks.find((x) => (pick.template !== undefined ? x.template === pick.template : x.host === pick.host && x.template === undefined) && (pick.host === undefined || x.host === pick.host)) : offer.default;
  if (!at) {
    const open = offer.picks.map((x) => x.template ?? x.host).join(', ');
    throw badRequest(asked ? `${pick.template ?? pick.host} is not a place ${f.item.key} may run for you; ${open ? `it may run on ${open}` : offer.says ?? 'it may run nowhere'}` : (offer.says ?? `${f.item.key} may run nowhere for you`));
  }
  const template = offer.held.find((t) => t.name === at.template);
  const { row } = await startConversation(ctx, p, o, { about: { item: f.item.key, start: true }, host: at.host, ...(template ? { template } : {}) });
  // The check of started work starts an item that holds its go already, and marks the start itself.
  const plan = pick.checked ? undefined : await planOfStart(ctx.db, f.item);
  if (!pick.checked) await itemTransaction(ctx.db, async (tx) => {
    await giveGo(tx, p.orgId, f.item.id, { by: p.userId, from: `sprout:${row.id}`, handed: true, ...(plan ? { plan } : {}), ...(at.template ? { seat: at.template } : {}) }, actorOf(p));
    await markStarted(tx, p.orgId, f.item.id, `${f.item.key} (${f.item.title}) starts in its own conversation.`);
  });
  ctx.log.info('sprout.item.started', { item: f.item.key, conversationId: row.id, host: at.host, ...(at.template ? { template: at.template } : {}), picked: asked });
  return { row, started: true, line: `${f.item.key} runs on ${at.title}` };
}

/** The ask an owner's press makes where they may not start builders: the item gets their go, and the check asks whoever may say yes. */
async function askToStart(ctx: AppContext, p: Principal, f: Found, seat: string | undefined): Promise<ItemStarted> {
  const who = await asksWho(ctx, f.item.workspaceId);
  const line = `${f.item.key} waits for a yes from ${who}, who may start builders in its space`;
  if (f.item.go?.held === 'right' && f.item.go.by === p.userId) return { started: false, asked: who, line };
  const plan = await planOfStart(ctx.db, f.item);
  await itemTransaction(ctx.db, (tx) => giveGo(tx, p.orgId, f.item.id, { by: p.userId, ...(plan ? { plan } : {}), ...(seat ? { seat } : {}) }, actorOf(p)));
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
  const rows = picks.map((x) => `  ${x.template ?? x.host}  ${x.title}${x === first ? '  (the default)' : ''}`);
  return [`${key} agent templates and machines: ${picks.length} may run it for you`, ...rows, ...(says ? [says] : []), ...(yes ? [`a start of yours waits for a yes from ${yes}, who may start builders in its space (guide#who-may-start-builders)`] : []), `start a run on one: {"item": "${key}", "delegate": "<name>"}, or POST /api/v1/items/${key}/start; with no name it runs on the default`].join('\n');
}

/**
 * Delegates an item to the agent a name means. A template is the agent
 * (ORC-0077 point 10): a name the reader may start the item on starts a run
 * of it there, as Start on its page does. Any other name is an agent here,
 * by its id or by its name among the person's own.
 */
export async function delegateTo(ctx: AppContext, p: Principal, ref: string, to: string, key: string | undefined): Promise<WriteAnswer> {
  if (!to.startsWith('agt_')) {
    const f = await findItem(ctx, p, ref);
    if (!(await barred(ctx, p, f)) && (await picksFor(ctx, p, f)).picks.some((x) => x.template === to)) {
      const r = await startOnItem(ctx, p, f.item.key, { template: to });
      return { status: r.started || r.resumed || r.asked ? 'done' : 'unchanged', line: r.line, key: f.item.key };
    }
  }
  return put(ctx, p, { item: ref, delegate: to }, key);
}
