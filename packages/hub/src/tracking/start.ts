/**
 * A person's start (VAN-3211). Anyone who may hand an item to agents may
 * start it, and a person's start wins: what used to refuse one is a
 * warning with its fix beside it. A start with a warning open is refused
 * once, with each warning and its fixes; the same start sent `anyway`
 * starts. Three things warn:
 *
 * - `waits`: it waits on something that is not in its running plan and
 *   that no builder works now.
 * - `parent`: a builder works another part of the same parent now.
 * - `over`: its running plan is over what its builders and people carry.
 *
 * Only the two hard limits hold a start (VAN-3200): builders at once, and
 * spend. Past either, the start queues, first in line, and the hub starts
 * it the moment the limit lets go; that is `queue`, which never asks for
 * `anyway`. An agent that works by itself never starts past a warning.
 *
 * A start gives the item a fresh go (go.ts): who started it, when, from
 * where, and past its wait when they said so, so whatever became of the
 * start before (its tries, a pause) is gone, and the check starts it. A
 * start in a running plan places the item first among the plan's work no
 * builder holds, and its go is the plan's. A start of an epic gives each
 * open part its go in its place. A person's abort pauses its go. A start
 * of a running sprint is its Start again: every open item of it gets a
 * fresh go (plan-stop.ts).
 */
import { startingWords, type Starting } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { money } from '../web/spend-words.ts';
import { itemUrl } from '../web/work-views.ts';
import { findItem, requireAuthor, type Found } from './access.ts';
import { isPlan } from './plans.ts';
import { pausePlan } from './plan-stop.ts';
import { standings, type Standing } from './budget.ts';
import { itemTransaction } from './feed.ts';
import { inPersonsConversation } from './filing.ts';
import { epicWork } from './epic-work.ts';
import { buildersAtWork, buildersStanding } from './fuse.ts';
import { builderTakes, fromLabel, MACHINE, type GoGiven } from './go.ts';
import { unheard } from './go-wake.ts';
import { giveGo, keepGo } from './go-give.ts';
import { answerRetry, retryAsked } from './retry.ts';
import { lockedWhile, lockOf, requireFree } from './lock.ts';
import { fitLine, planFit } from './plan-fit.ts';
import { workOutAgain } from './plan-graph.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { startingOf } from './starting.ts';
import { stateById } from './store.ts';
import type { ItemState } from './state.ts';
import { actorOf, put, repeat, type PutInput, type WriteAnswer } from './write.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** A call to the hub's own API, as a fix makes it. */
export interface StartCall {
  readonly method: 'PUT' | 'POST';
  readonly url: string;
  readonly body: Readonly<Record<string, unknown>>;
}

/** One way to clear a warning: a call to the hub's own API, or a page to open. */
export interface StartFix {
  readonly label: string;
  readonly call?: StartCall;
  readonly href?: string;
}

/** Something a person should know before they start an item; a start sent `anyway` starts past it. */
export interface StartWarning {
  readonly id: 'waits' | 'parent' | 'over';
  /** One sentence, in plain words. */
  readonly why: string;
  readonly fixes: readonly StartFix[];
}

/** What starting an item now would do, as its page and Orchestrate's start ask show it. */
export interface StartAnswer {
  readonly item: string;
  /** It may start: it is open, and nobody works it yet. */
  readonly can: boolean;
  /** Why it may not, when it may not. */
  readonly not?: string;
  readonly warnings: readonly StartWarning[];
  /** A hard limit is full: the start queues first in line and starts the moment it lets go. Never a warning. */
  readonly queue?: { readonly why: string; readonly fixes: readonly StartFix[] };
  /** Each start under way with no builder at it yet, by key: the item's own, or an epic's open parts'. */
  readonly starting?: Readonly<Record<string, Starting>>;
  readonly limits: {
    readonly builders: { readonly at: number; readonly of?: number };
    /** The spend limit nearest its end, as "$412 of $1,500 this month"; none when no limit is set. */
    readonly spend?: { readonly line: string; readonly reached: boolean };
  };
  /** The running plan it starts in. */
  readonly plan?: { readonly key: string; readonly title: string };
  /** The start with no warning open; with one, the same start sent anyway. */
  readonly go: StartFix;
}

const ITEMS = '/api/v1/items';
const startCall = (key: string, anyway: boolean): StartCall => ({ method: 'PUT', url: ITEMS, body: { item: key, start: anyway ? 'anyway' : true } });
const named = (x: { readonly key: string; readonly title: string }): string => `${x.key} (${x.title})`;

/** The running plan an item is in, if it is in one that runs. */
async function runningPlan(db: Db, s: ItemState): Promise<ItemState | undefined> {
  if (!s.plan) return undefined;
  const plan = await stateById(db, s.plan.id);
  return plan && plan.class === 'in-progress' ? plan : undefined;
}

/** The spend limit on the person's agents or the house that is nearest its end, in words. */
export function spendOf(all: readonly Standing[]): StartAnswer['limits']['spend'] {
  const near = [...all].sort((a, b) => Number(b.reached) - Number(a.reached) || b.spent / b.budget.amount - a.spent / a.budget.amount)[0];
  if (!near) return undefined;
  const b = near.budget;
  const text = (n: number): string => (b.measure === 'money' && b.currency ? money({ currency: b.currency, amount: n }) : `${n} ${b.measure}`);
  return { line: `${text(near.spent)} of ${text(b.amount)} ${b.span === 'day' ? 'today' : `this ${b.span}`}`, reached: near.reached };
}

/** The starts under way on the item and on each open part under it, by key. */
async function startsUnder(ctx: AppContext, p: Principal, s: Pick<ItemState, 'id' | 'key'>): Promise<Record<string, Starting>> {
  const keys = new Map([[s.id, s.key], ...(await epicWork(ctx.db, s.id)).map((w) => [w.id, w.key] as const)]);
  // Read where writes land: the page reads this right after its own start.
  const all = await startingOf(ctx, ctx.db, p.orgId, [...keys.keys()]);
  return Object.fromEntries([...all].map(([id, x]) => [keys.get(id)!, x.starting]));
}

/** What starting the item now would do: the warnings, each with its fixes, the two hard limits, and the start itself. */
export async function startAnswer(ctx: AppContext, p: Principal, f: Found): Promise<StartAnswer> {
  const s = f.item;
  const db = ctx.dbRead;
  const plan = await runningPlan(db, s);
  const atWork = await buildersAtWork(db, p.orgId);
  const working = new Set(atWork.map((w) => w.key));
  const scope = (await maybe<{ scope: string | null }>(db, 'select coalesce(i.scope, w.scope) as scope from items i join workspaces w on w.id = i.workspace_id where i.id = $1', [s.id]))?.scope ?? null;
  const [builders, spent, begun] = await Promise.all([buildersStanding(db, p.orgId, scope), standings(db, p.orgId, [{ person: p.userId }, { house: true }]), startsUnder(ctx, p, s)]);
  const own = begun[s.key];
  const spend = spendOf(spent);
  const go = { label: 'Start', call: startCall(s.key, false) };
  const base = { item: s.key, ...(Object.keys(begun).length ? { starting: begun } : {}), limits: { builders: { at: builders.at, ...(builders.of !== undefined ? { of: builders.of } : {}) }, ...(spend ? { spend } : {}) }, ...(plan ? { plan: { key: plan.key, title: plan.title } } : {}) };
  const closed = s.class === 'done' || s.class === 'parked';
  // One on its way needs no second press: the answer says where it stands.
  if (!closed && (own?.step === 'opening' || own?.step === 'asleep')) return { ...base, can: false, not: `${s.key} ${startingWords(own).replace(/^(Res|S)tarting/, (w) => `is ${w.toLowerCase()}`).replace(/^S/, 's')}`, warnings: [], go };
  const lock = closed || working.has(s.key) ? undefined : await lockOf(ctx.db, p.orgId, s.id);
  if (lock) return { ...base, can: false, not: `${s.key} is ${lockedWhile(lock, lock.planId === s.id).replace(/^L/, 'l').replace(/\.$/, '')}`, warnings: [], go };
  if (closed || working.has(s.key)) return { ...base, can: false, not: closed ? `${s.key} is ${s.class === 'done' ? 'done' : 'parked'}` : `${s.key} is at work now`, warnings: [], go };

  const warnings: StartWarning[] = [];
  const anyway: StartFix = { label: 'Start anyway', call: startCall(s.key, true) };
  const waits = await db.query<{ name: string; title: string | null; plan: string | null }>(
    `select ${WAIT_NAME} as name, t.title, t.plan_id as plan from ${WAIT_LINKS} l left join items t on t.id = l.target where l.item_id = $1 and ${OPEN_WAIT} order by name`,
    [s.id],
  );
  const outside = waits.filter((w) => !(plan && w.plan === plan.id) && !working.has(w.name));
  for (const w of outside) {
    const what = w.title ? named({ key: w.name, title: w.title }) : w.name;
    const add: StartFix[] = plan && w.title ? [{ label: 'Add it to the plan', call: { method: 'PUT', url: ITEMS, body: { item: w.name, plan: plan.key, place: { before: s.key } } } }] : [];
    warnings.push({ id: 'waits', why: `It waits on ${what}, which is ${plan ? `not in ${plan.title}` : 'not done'}, and no builder works it.`, fixes: [...add, anyway] });
  }
  const parent = (await maybe<{ id: string | null; key: string | null; title: string | null }>(db, 'select p.id, p.key, p.title from items i left join items p on p.id = i.parent_id where i.id = $1', [s.id])) ?? undefined;
  if (parent?.id) {
    const waitsOn = new Set(waits.map((w) => w.name));
    const sibs = await db.query<{ key: string; title: string }>('select key, title from items where parent_id = $1 and id <> $2 order by key', [parent.id, s.id]);
    for (const b of sibs.filter((x) => working.has(x.key) && !waitsOn.has(x.key))) {
      const queue: StartFix = { label: 'Queue behind it', call: { method: 'POST', url: `${ITEMS}/batch`, body: { actions: [{ verb: 'link', item: s.key, rel: 'waits-on', target: b.key, key: `queue:${s.key}:${b.key}:${Date.now()}` }, { verb: 'put', item: s.key, start: true, key: `start:${s.key}:${Date.now()}` }] } } };
      warnings.push({ id: 'parent', why: `A builder is on ${named(b)}, another part of ${named({ key: parent.key!, title: parent.title! })}.`, fixes: [queue, anyway] });
    }
  }
  if (plan) {
    const line = fitLine(await planFit(ctx, p, plan, new Date().toISOString().slice(0, 10)));
    if (line.fits === false) warnings.push({ id: 'over', why: `${plan.title} is ${line.head.toLowerCase()}: ${line.hours}.`, fixes: [{ label: 'Open plan', href: itemUrl(await slugOf(db, plan.workspaceId), plan.key) }, anyway] });
  }
  const full = builders.of !== undefined && builders.at >= builders.of;
  const keep: StartFix = { label: 'Keep it first', call: startCall(s.key, warnings.length > 0) };
  const queue = spend?.reached
    ? { why: `The spend limit is reached, ${spend.line}. It starts when that lifts, first in line.`, fixes: [keep] }
    : full
      ? { why: `${builders.of === 1 ? 'The one builder is' : builders.of === 2 ? 'Both builders are' : `All ${builders.of} builders are`} busy. It starts the moment one lets go, first in line.`, fixes: [keep] }
      : undefined;
  return { ...base, can: true, warnings, ...(queue ? { queue } : {}), go: { label: queue ? (spend?.reached ? 'Start when spend allows' : 'Start when a builder is free') : warnings.length ? 'Start' : 'Start now', call: startCall(s.key, warnings.length > 0) } };
}

async function slugOf(db: Db, workspaceId: string): Promise<string> {
  return (await workspaceById(db, workspaceId))?.slug ?? '';
}

/** The refusal of a start with warnings open: each warning, its fixes, and the start that goes past them. */
function refusal(a: StartAnswer): HttpError {
  const lines = a.warnings.map((w) => `${w.why} ${w.fixes.filter((x) => x.call).map((x) => `${x.label}: ${x.call!.method} ${x.call!.url} ${JSON.stringify(x.call!.body)}`).join('; ')}`);
  return new HttpError(409, `${a.item} has ${a.warnings.length === 1 ? 'one thing' : `${a.warnings.length} things`} to know before it starts (VAN-3211). ${lines.join(' ')} A person may start it past them with {"item": "${a.item}", "start": "anyway"}.`, { start: a });
}

/** What an agent working by itself is told when it tries to start past a warning. */
export const AGENT_STARTS_NO_WAIT = 'an agent working by itself never starts an item past a warning (VAN-3211): only a person, or an agent a person asked in their own conversation, starts it anyway. Say what it waits on in a note on the item you serve';

/** What an agent working by itself is told when it starts an item that stopped and asks its person what to do. */
export const AGENT_NEVER_RETRIES = 'this item stopped more than once with nothing gained, and asks its person whether to try again or let it go. Only they answer, on its card or by pressing Start';

/** Starts an item for the caller: past its warnings when `anyway`, first in line in its running plan, with a fresh go that keeps what they said. */
export async function startItem(ctx: AppContext, p: Principal, ref: string, anyway: boolean, key: string | undefined, words?: string): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  if (isPlan(f.kind.definition)) {
    requireAuthor(f);
    await requireFree(ctx.db, p, f.item);
    const { open } = await pausePlan(ctx, p, f, false);
    return { status: 'done', line: `${f.item.key} (${f.item.title}) starts again: its ${open} open ${open === 1 ? 'item gets' : 'items get'} a fresh start, and each starts in the sprint's order as builders free`, key: f.item.key };
  }
  await requireFree(ctx.db, p, f.item);
  const a = await startAnswer(ctx, p, f);
  const s = f.item;
  if (!a.can) return { status: 'unchanged', line: `unchanged: ${a.not}`, key: s.key };
  const actor = actorOf(p);
  const person = await inPersonsConversation(ctx.db, p.orgId, actor);
  if (a.warnings.length && !anyway) throw refusal(a);
  if (a.warnings.length && !person) throw new HttpError(403, AGENT_STARTS_NO_WAIT);
  if (!person && retryAsked(s)) throw new HttpError(403, AGENT_NEVER_RETRIES);
  const past = a.warnings.some((w) => w.id === 'waits');
  const plan = await runningPlan(ctx.db, s);
  if (plan && person) {
    const first = await maybe<{ key: string }>(
      ctx.db,
      `select i.key from items i where i.plan_id = $1 and i.class not in ('done', 'parked') and i.id <> $2 and not (i.claim_until is not null and i.claim_until > now()) and i.holders = '[]'::jsonb and not (i.key = any($3::text[])) order by i.plan_rank collate "C", i.key limit 1`,
      [plan.id, s.id, (await buildersAtWork(ctx.db, p.orgId)).map((w) => w.key)],
    );
    // First in line is the person's word on order; one the plan will not take from them still starts where it stands.
    if (first && (s.plan?.rank ?? '') > (await rankOf(ctx.db, first.key)))
      await put(ctx, p, { item: s.key, plan: plan.key, place: { before: first.key } }, undefined).catch((err: unknown) => ctx.log.info('start.place.refused', { item: s.key, error: err as Error }));
  }
  const from = fromLabel(p);
  const said = words?.trim() || undefined;
  const given = (planId: string | undefined, beyond: boolean): GoGiven => ({ by: p.userId, ...(from ? { from } : {}), ...(said ? { words: said } : {}), ...(planId ? { plan: planId } : {}), ...(beyond ? { past: true as const } : {}) });
  // An epic is never handed to a builder: each open part no go holds yet gets one in its place (epic-work.ts).
  const work = await epicWork(ctx.db, s.id);
  if (work.length) {
    const fresh = work.filter((w) => !w.carried);
    const failed = work.filter((w) => a.starting?.[w.key]?.step === 'failed');
    if (!fresh.length && failed.length) {
      await itemTransaction(ctx.db, async (tx) => {
        for (const w of failed) await giveGo(tx, p.orgId, w.id, given(await planOf(tx, w.id), false), actor);
      });
      return { status: 'done', line: `${s.key} tries again the ${failed.length === 1 ? 'part that' : `${failed.length} parts that`} could not start`, key: s.key };
    }
    if (!fresh.length) return { status: 'unchanged', line: `unchanged: every open part of ${s.key} is started already`, key: s.key };
    await itemTransaction(ctx.db, async (tx) => {
      for (const w of fresh) await giveGo(tx, p.orgId, w.id, given(await planOf(tx, w.id), false), actor);
    });
    const free = fresh.filter((w) => !w.waits).length;
    const rest = fresh.length - free;
    const held = rest ? `, and ${rest === 1 ? 'one starts' : `${rest} start`} as what ${rest === 1 ? 'it waits' : 'they wait'} on ships` : '';
    const now = a.queue ? `are first in line: ${a.queue.why.split('. ')[0]}` : `${free === 1 ? 'starts' : 'start'} now, each with a builder of its own`;
    return { status: 'done', line: `${s.key} is an epic, so its work starts, never the epic: ${free} of its ${fresh.length} open ${fresh.length === 1 ? 'part' : 'parts'} ${now}${held}`, key: s.key };
  }
  await itemTransaction(ctx.db, async (tx) => {
    await answerRetry(tx, p.orgId, s.id, actor);
    await giveGo(tx, p.orgId, s.id, given(plan?.id, past), actor);
  });
  const where = plan ? ` in ${plan.title}` : '';
  const line = a.queue ? `${s.key} is first in line${where}: ${a.queue.why.split('. ')[0]}, and it starts the moment that lets go` : `${s.key} starts now${where}${past ? ', past what it waits on' : ''}`;
  const deaf = await unheard(ctx.db, { orgId: p.orgId, by: p.userId, ...(from ? { from } : {}), seat: MACHINE, scope: s.scope, builder: false });
  return { status: 'done', line: deaf ? `${line}; ${deaf}` : line, key: s.key };
}

/** The running plan an item is in, by id. */
async function planOf(db: Db, id: string): Promise<string | undefined> {
  const s = await stateById(db, id);
  return s ? (await runningPlan(db, s))?.id : undefined;
}

async function rankOf(db: Db, key: string): Promise<string> {
  return (await maybe<{ r: string | null }>(db, 'select plan_rank as r from items where key = $1', [key]))?.r ?? '';
}

/** The running plan an item is in, by id, for its go: a start in a running plan is the plan's. */
export async function planOfStart(db: Db, s: ItemState): Promise<string | undefined> {
  return (await runningPlan(db, s))?.id;
}

/** Pauses an item's go, as the person: it starts again only when they start it. Work in a running plan that has no go yet gets the plan's, paused, so it never starts by joining. Answers whether it had one to pause. */
export async function pauseGo(ctx: AppContext, p: Principal, s: ItemState): Promise<boolean> {
  const plan = s.go ? undefined : await planOfStart(ctx.db, s);
  if (!s.go && !plan) return false;
  const from = fromLabel(p);
  await itemTransaction(ctx.db, async (tx) => {
    if (plan) await giveGo(tx, p.orgId, s.id, { by: p.userId, ...(from ? { from } : {}), plan }, actorOf(p));
    await keepGo(tx, p.orgId, s.id, { paused: true }, actorOf(p));
  });
  return true;
}

/** A put that may carry a start, or a plan's Work it out again: the fields it changes first, then the act on the item it names. */
export async function putOrStart(ctx: AppContext, p: Principal, input: PutInput & { readonly start?: true | 'anyway' | undefined; readonly workout?: true | undefined; readonly words?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const { start, workout, words, ...rest } = input;
  if (workout) {
    if (!rest.item || start !== undefined || words !== undefined || Object.entries(rest).some(([k, v]) => v !== undefined && k !== 'item')) throw badRequest('workout stands alone: it names the plan to work out again, as item');
    return workOutAgain(ctx, p, rest.item, key);
  }
  if (start === undefined) {
    if (words !== undefined) throw badRequest('words go with a start: what the person said as they started it');
    return put(ctx, p, rest, key);
  }
  if (!rest.item) throw badRequest('a start names the item it starts, as item');
  if (Object.entries(rest).some(([k, v]) => v !== undefined && k !== 'item')) await put(ctx, p, rest, key ? `${key}:put` : undefined);
  return startItem(ctx, p, rest.item, start === 'anyway', key, words);
}

/** Whether a builder takes this kind of item, so a person may start it. */
export const startsWork = (f: Pick<Found, 'kind'>): boolean => builderTakes(f.kind.definition.root);

/** Whether the caller may start a builder on this item (VAN-3211): anyone who may change an open item a builder takes, never a module's own app. */
export const buildsFor = (p: Pick<Principal, 'module'>, f: Found): boolean => startsWork(f) && !p.module && f.caller.role === 'author' && !f.locked && !f.managed && !f.bundled && f.item.class !== 'done' && f.item.class !== 'parked';
