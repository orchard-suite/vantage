/**
 * A person's start (VAN-3211). Whoever may start builders in the item's
 * space starts it (VAN-2045); whoever changes it, or owns it, and may
 * not, asks someone who may, with the same press: it says Ask to start,
 * and the item waits for their yes (start-asks.ts). A person's start wins: what used to refuse one is a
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
 * `anyway`. An agent that works by itself never starts past a warning. A
 * start sent `now` goes past everything it waits on, work a builder is on
 * too: it is the day's Start now, on a row that says what it waits on. A
 * start sent `after` keeps the wait: the item starts by itself once what it
 * waits on ends, which is how work and all in its way start in one press.
 *
 * A start gives the item a fresh go (go.ts): who started it, when, from
 * where, and past its wait when they said so, so whatever became of the
 * start before (its tries, a pause) is gone, and the check starts it. A
 * start in a running plan places the item first among the plan's work no
 * builder holds, and its go is the plan's. A start of an epic gives each
 * open part its go in its place, and runs them as a plan (epic-plan.ts).
 * A person's abort pauses its go. A start of a running sprint is its
 * Start again: every open item of it gets a fresh go (plan-stop.ts). A
 * start with a day starts nothing now (plan-day.ts).
 */
import { startingWords, type Starting } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { money } from '../web/spend-words.ts';
import { itemUrl } from '../web/work-views.ts';
import { findItem, requireAuthor, type Found } from './access.ts';
import { isPlan, planName } from './plans.ts';
import { pausePlan } from './plan-stop.ts';
import { standings, type Standing } from './budget.ts';
import { itemTransaction } from './feed.ts';
import { inPersonsConversation } from './filing.ts';
import { epicWork, type EpicPart } from './epic-work.ts';
import { planEpic, runEpicPlan } from './epic-plan.ts';
import { buildersAtWork, buildersStanding } from './fuse.ts';
import { builderTakes, fromLabel, goStands, MACHINE, seatOf, type GoGiven } from './go.ts';
import { unheard } from './go-wake.ts';
import { machineOf } from './go-acts.ts';
import { giveGo, keepGo } from './go-give.ts';
import { noStart, startReach, whoStarts, type StartReach, type Yes } from '../starters.ts';
import { answerRetry, retryAsked } from './retry.ts';
import { lockedWhile, lockOf, requireFree } from './lock.ts';
import { fitLine, planFit } from './plan-fit.ts';
import { startOf } from './start-asks.ts';
import { askTitle } from './question-shape.ts';
import { refuseStart } from './seen.ts';
import { startChain, startFirst, type StartFirst } from './start-first.ts';
import { workOutAgain } from './plan-graph.ts';
import { putOff, type DayPick } from './plan-day.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { landedAhead, landedShort } from './landed.ts';
import { startingOf } from './starting.ts';
import { stateById } from './store.ts';
import type { ItemState, Question } from './state.ts';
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
  /** One sentence, in plain words, that names what it is about. */
  readonly why: string;
  /** The same in few words, for a line that names what it is about beside it. */
  readonly head: string;
  /** What it is about: the work it waits on, the other builder's work, or the plan. */
  readonly about: { readonly key: string; readonly title?: string; readonly href?: string };
  /** What it means for the start, in a line under what it is about. */
  readonly says?: string;
  /** Ways to clear it that are no start: work the plan takes in, or the plan to open. */
  readonly fixes: readonly StartFix[];
}

/** What a person should know before they start an item, and each way to start it. */
export interface StartAhead {
  readonly warnings: readonly StartWarning[];
  /** Its work landed though nobody started it, as a sentence with no full stop: a start checks its open lines first, so it is never a warning. */
  readonly landed?: string;
  /** An epic's: the work outside it that it needs and nobody started, with one press for all of it. It holds nothing: its own parts start as what they wait on ships. */
  readonly first?: StartFirst;
  /** A hard limit is full: the start queues first in line and starts the moment it lets go. Never a warning. */
  readonly queue?: { readonly limit: 'builders' | 'spend'; readonly why: string };
  /** Starts it once the builders on other parts of its parent finish; none when nobody is on one, or when it waits on work nobody does. */
  readonly after?: StartFix;
  /** It waits on work nobody started: everything one press starts, in order, the item last unless it is started already (VAN-5084). None when nothing in its way is the reader's to start. */
  readonly chain?: readonly string[];
  /** The start with no warning open; with one, the same start sent anyway. */
  readonly go: StartFix;
  /** The reader may not start builders in its space, so the press asks someone who may: whom, and where. Absent when the press starts it. */
  readonly ask?: { readonly who: string; readonly space: string };
}

/** What starting an item now would do, as its page and each list's start ask show it. */
export interface StartAnswer extends StartAhead {
  readonly item: string;
  /** It may start: it is open, and nobody works it yet. */
  readonly can: boolean;
  /** Why it may not, when it may not. */
  readonly not?: string;
  /** Each start under way with no builder at it yet, by key: the item's own, or an epic's open parts'. */
  readonly starting?: Readonly<Record<string, Starting>>;
  readonly limits: {
    readonly builders: { readonly at: number; readonly of?: number };
    /** The spend limit nearest its end, as "$412 of $1,500 this month"; none when no limit is set. */
    readonly spend?: { readonly line: string; readonly reached: boolean };
  };
  /** The running plan it starts in. */
  readonly plan?: { readonly key: string; readonly title: string };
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

/** What a start reads before it answers: who is at work, the two limits, and the plan that runs it. */
interface Stands {
  readonly plan?: ItemState | undefined;
  readonly working: ReadonlySet<string>;
  readonly limits: StartAnswer['limits'];
  readonly ahead: StartAhead;
  /** What the reader's press does here: it starts, it asks, or neither. */
  readonly reach: StartReach | undefined;
  /** Who may say yes, when the reader may not start it. */
  readonly yes?: Yes | undefined;
}

/** "Start after SW-6", "Start after both", or "Start after all 3". */
const afterWords = (keys: readonly string[]): string => `Start after ${keys.length === 1 ? keys[0]! : keys.length === 2 ? 'both' : `all ${keys.length}`}`;

/** What to know before the item starts, and each way to start it, whether or not it may start now. */
async function standing(ctx: AppContext, p: Principal, f: Found): Promise<Stands> {
  const s = f.item;
  const db = ctx.dbRead;
  const atWork = buildersAtWork(db, p.orgId);
  const [plan, facts, open, work, spent, reach] = await Promise.all([
    runningPlan(db, s),
    maybe<{ scope: string | null; parent: string | null; key: string | null; title: string | null; top: boolean; epic: boolean }>(
      db,
      "select coalesce(i.scope, w.scope) as scope, p.id as parent, p.key, p.title, p.parent_id is null as top, i.parent_id is null and exists (select 1 from items c where c.parent_id = i.id and c.class not in ('done', 'parked')) as epic from items i join workspaces w on w.id = i.workspace_id left join items p on p.id = i.parent_id where i.id = $1",
      [s.id],
    ),
    db.query<{ name: string; title: string | null; plan: string | null; space: string | null; stands: boolean }>(
      `select ${WAIT_NAME} as name, t.title, t.plan_id as plan, coalesce(t.class in ('not-started', 'in-progress') and ${goStands('t')}, false) as stands, tw.slug as space from ${WAIT_LINKS} l left join items t on t.id = l.target left join workspaces tw on tw.id = t.workspace_id where l.item_id = $1 and ${OPEN_WAIT} order by name`,
      [s.id],
    ),
    atWork,
    standings(db, p.orgId, [{ person: p.userId }, { space: s.workspaceId }, { house: true }]),
    startOf(ctx, p, f),
  ]);
  const yes = reach === 'starts' ? undefined : (await whoStarts(db, [s.workspaceId])).get(s.workspaceId);
  const [builders, first] = await Promise.all([buildersStanding(db, p.orgId, facts?.scope ?? null, atWork), facts?.epic ? startFirst(ctx, p, s) : undefined]);
  const spend = spendOf(spent);
  const working = new Set(work.map((w) => w.key));

  const warnings: StartWarning[] = [];
  // An epic's start starts its open parts, so it checks nothing.
  const landed = facts?.epic ? undefined : landedAhead(s);
  // An epic's start starts its parts, and what the epic itself waits on holds none of them (epic-work.ts).
  const waits = facts?.epic ? [] : open;
  // Work a start already stands on is on its way, so what waits on it starts after it.
  const outside = waits.filter((w) => !(plan && w.plan === plan.id) && !working.has(w.name) && !w.stands);
  for (const w of outside) {
    const what = w.title ? named({ key: w.name, title: w.title }) : w.name;
    const add: StartFix[] = plan && w.title ? [{ label: `Add ${w.name} to the plan`, call: { method: 'PUT', url: ITEMS, body: { item: w.name, plan: plan.key, place: { before: s.key } } } }] : [];
    warnings.push({
      id: 'waits',
      why: `It waits on ${what}, which is ${plan ? `not in ${plan.title}` : 'not done'}, and no builder works it.`,
      head: 'It waits on work no builder is on',
      about: { key: w.name, ...(w.title ? { title: w.title } : {}), ...(w.space ? { href: itemUrl(w.space, w.name) } : {}) },
      fixes: add,
    });
  }
  const chain = waits.length && reach === 'starts' ? await startChain(ctx, p, s) : undefined;
  const waitsOn = new Set(waits.map((w) => w.name));
  const beside = facts?.parent ? work.filter((w) => w.parent === facts.parent && w.key !== s.key && !waitsOn.has(w.key)) : [];
  for (const b of beside) {
    const whole = facts!.top ? 'its epic' : facts!.key!;
    warnings.push({
      id: 'parent',
      why: `A builder is on ${named(b)}, another part of ${named({ key: facts!.key!, title: facts!.title! })}.`,
      head: `A builder is on another part of ${whole}`,
      about: { key: b.key, title: b.title, href: itemUrl(b.workspace, b.key) },
      says: `A builder is on it now. It is part of ${facts!.top ? 'the same epic' : `${facts!.key!} too`}, so the two may touch the same code.`,
      fixes: [],
    });
  }
  if (plan) {
    const line = fitLine(await planFit(ctx, p, plan, new Date().toISOString().slice(0, 10)));
    if (line.fits === false) {
      const href = itemUrl(await slugOf(db, plan.workspaceId), plan.key);
      warnings.push({ id: 'over', why: `${plan.title} is ${line.head.toLowerCase()}: ${line.hours}.`, head: 'Its plan holds more work than fits', about: { key: plan.key, title: plan.title, href }, says: `${line.head}: ${line.hours}.`, fixes: [{ label: 'Open plan', href }] });
    }
  }
  // It waits for the builders beside it as for any other work: a link each, then its start. Past a wait nobody works, it would start past these too, so there it is not offered.
  const past = warnings.some((w) => w.id === 'over');
  const stamp = Date.now();
  const after: StartFix | undefined =
    reach === 'starts' && beside.length && !outside.length
      ? {
          label: afterWords([...waitsOn, ...beside.map((b) => b.key)]),
          call: { method: 'POST', url: `${ITEMS}/batch`, body: { actions: [...beside.map((b) => ({ verb: 'link', item: s.key, rel: 'waits-on', target: b.key, key: `queue:${s.key}:${b.key}:${stamp}` })), { verb: 'put', item: s.key, start: past ? 'anyway' : true, key: `start:${s.key}:${stamp}` }] } },
        }
      : undefined;
  const full = builders.of !== undefined && builders.at >= builders.of;
  // A start that waits for a yes takes no place in line: whoever says yes does, on their own limit.
  const ask = reach === 'starts' ? undefined : { who: yes?.who ?? 'a Platform admin', space: yes?.space ?? 'its space' };
  const queue: StartAhead['queue'] = ask ? undefined : spend?.reached
    ? { limit: 'spend', why: `The spend limit is reached, ${spend.line}. It goes first in line.` }
    : full
      ? { limit: 'builders', why: `${builders.of === 1 ? 'The one builder is' : builders.of === 2 ? 'Both builders are' : `All ${builders.of} builders are`} busy. It goes first in line.` }
      : undefined;
  // Work that waits only on what is being built, or on its own plan's work, starts when that ends, and its button says so.
  const label = ask ? 'Ask to start' : waitsOn.size && !outside.length ? afterWords([...waitsOn]) : queue ? (queue.limit === 'spend' ? 'Start when spend allows' : 'Start when a builder is free') : 'Start';
  return {
    plan,
    working,
    limits: { builders: { at: builders.at, ...(builders.of !== undefined ? { of: builders.of } : {}) }, ...(spend ? { spend } : {}) },
    ahead: { warnings, ...(landed ? { landed: landedShort(landed) } : {}), ...(first ? { first } : {}), ...(queue ? { queue } : {}), ...(after ? { after } : {}), ...(chain ? { chain } : {}), go: { label, call: startCall(s.key, warnings.length > 0) }, ...(ask ? { ask } : {}) },
    reach,
    yes,
  };
}

/** What an item's own page says before a start: nothing for work that is over, or that a builder is on now. */
export async function startAhead(ctx: AppContext, p: Principal, f: Found): Promise<StartAhead | undefined> {
  if (f.item.class === 'done' || f.item.class === 'parked') return undefined;
  const at = await standing(ctx, p, f);
  return at.working.has(f.item.key) || !at.reach ? undefined : at.ahead;
}

/** What starting the item now would do: the warnings, the two hard limits, and each way to start it. */
export async function startAnswer(ctx: AppContext, p: Principal, f: Found): Promise<StartAnswer> {
  const s = f.item;
  const [{ plan, working, limits, ahead, reach, yes }, begun] = await Promise.all([standing(ctx, p, f), startsUnder(ctx, p, s)]);
  const own = begun[s.key];
  const base = { item: s.key, ...(Object.keys(begun).length ? { starting: begun } : {}), limits, ...(plan ? { plan: { key: plan.key, title: plan.title } } : {}) };
  const no = (not: string): StartAnswer => ({ ...base, can: false, not, warnings: [], go: { label: 'Start', call: startCall(s.key, false) } });
  const closed = s.class === 'done' || s.class === 'parked';
  // One on its way needs no second press: the answer says where it stands.
  if (!closed && (own?.step === 'opening' || own?.step === 'asleep')) return no(`${s.key} ${startingWords(own).replace(/^(Res|S)tarting/, (w) => `is ${w.toLowerCase()}`).replace(/^S/, 's')}`);
  if (closed) return no(`${s.key} is ${s.class === 'done' ? 'done' : 'parked'}`);
  if (working.has(s.key)) return no(`${s.key} is at work now`);
  const lock = await lockOf(ctx.db, p.orgId, s.id);
  if (!reach) return no(noStart(s.key, yes).replace(/^you/, 'You'));
  // What someone may start needs no yes a second time, and an ask that waits needs no second one.
  if (reach === 'asks' && own?.step === 'asked') return no(`${s.key} waits for a yes from ${own.who}, who ${own.who.includes(' or ') ? 'were' : 'was'} asked already`);
  if (reach === 'asks' && standsStarted(s) && own?.step !== 'failed') return no(`${s.key} is started already, and goes on by itself`);
  if (lock) return no(`${s.key} is ${lockedWhile(lock, lock.planId === s.id).replace(/^L/, 'l').replace(/\.$/, '')}`);
  return { ...base, can: true, ...ahead };
}

/** An item whose start stands: someone gave it a go nobody paused, no yes holds it, and nothing about it asks its person. */
const standsStarted = (s: ItemState): boolean => !!s.go && !s.go.walkIn && !s.go.paused && s.go.held !== 'right' && s.go.move !== 'person';

async function slugOf(db: Db, workspaceId: string): Promise<string> {
  return (await workspaceById(db, workspaceId))?.slug ?? '';
}

/** The refusal of a start with warnings open: each warning, its fixes, the start that waits, and the start that goes past them. */
function refusal(a: StartAnswer): HttpError {
  const say = (x: StartFix): string[] => (x.call ? [`${x.label}: ${x.call.method} ${x.call.url} ${JSON.stringify(x.call.body)}`] : []);
  const lines = [...a.warnings.map((w) => [w.why, ...w.fixes.flatMap(say)].join(' ')), ...(a.after ? say(a.after) : [])];
  return new HttpError(409, `${a.item} has ${a.warnings.length === 1 ? 'one thing' : `${a.warnings.length} things`} to know before it starts (VAN-3211). ${lines.join(' ')} A person may start it past them with {"item": "${a.item}", "start": "anyway"}.`, { start: a });
}

/** What an agent working by itself is told when it tries to start past a warning. */
export const AGENT_STARTS_NO_WAIT = 'an agent working by itself never starts an item past a warning (VAN-3211): only a person, or an agent a person asked in their own conversation, starts it anyway. Say what it waits on in a note on the item you serve';

/** What an agent working by itself is told when it starts an item that stopped and asks its person what to do. */
export const AGENT_NEVER_RETRIES = 'this item stopped more than once with nothing gained, and asks its person whether to try again or let it go. Only they answer, on its card or by pressing Start';

/** Starts an item for the caller: past its warnings when `anyway`, past all it waits on too when that is `now`, or past every warning but what it waits on when that is `after`, so it starts once that ends; on the agent template `seat` when one is named; first in line in its running plan, with a fresh go that keeps what they said. */
export async function startItem(ctx: AppContext, p: Principal, ref: string, anyway: boolean | 'now' | 'after', key: string | undefined, words?: string, seat?: string): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  if (isPlan(f.kind.definition)) {
    requireAuthor(f);
    await requireFree(ctx.db, p, f.item);
    const { open, asks, who, not } = await pausePlan(ctx, p, f, false);
    const fresh = open - asks - not;
    const said = [
      fresh || (!asks && !not) ? `its ${fresh} open ${fresh === 1 ? 'item gets' : 'items get'} a fresh start, and each starts in the sprint's order as builders free` : '',
      asks ? `${asks} ${asks === 1 ? 'waits' : 'wait'} for a yes from ${who}` : '',
      not ? `${not} ${not === 1 ? 'is' : 'are'} not yours to start` : '',
    ].filter(Boolean);
    return { status: 'done', line: `${f.item.key} (${f.item.title}) starts again: ${said.join('; ')}`, key: f.item.key };
  }
  const s = f.item;
  await refuseStart(ctx.db, p, actorOf(p), s);
  if (!(await startReach(ctx.db, p.userId, [s.id])).size) throw forbidden(noStart(s.key, (await whoStarts(ctx.db, [s.workspaceId])).get(s.workspaceId)));
  await requireFree(ctx.db, p, s);
  const a = await startAnswer(ctx, p, f);
  if (!a.can) return { status: 'unchanged', line: `unchanged: ${a.not}`, key: s.key };
  const actor = actorOf(p);
  const person = await inPersonsConversation(ctx.db, p.orgId, actor);
  if (a.warnings.length && !anyway) throw refusal(a);
  // Now goes past every open wait, one a builder is on too; anyway goes only past what nobody works.
  const skips = anyway === 'now' && !!(await maybe(ctx.db, `select 1 from ${WAIT_LINKS} l where l.item_id = $1 and ${OPEN_WAIT} limit 1`, [s.id]));
  if ((a.warnings.length || skips) && !person) throw new HttpError(403, AGENT_STARTS_NO_WAIT);
  if (!person && retryAsked(s)) throw new HttpError(403, AGENT_NEVER_RETRIES);
  const past = skips || (anyway !== 'after' && a.warnings.some((w) => w.id === 'waits'));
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
  const given = (planId: string | undefined, beyond: boolean): GoGiven => ({ by: p.userId, ...(from ? { from } : {}), ...(said ? { words: said } : {}), ...(planId ? { plan: planId } : {}), ...(seat ? { seat } : {}), ...(beyond ? { past: true as const } : {}) });
  // An epic is never handed to a builder: each open part no go holds yet gets one in its place (epic-work.ts).
  const parts = await epicWork(ctx.db, s.id);
  if (parts.length) {
    const reach = await startReach(ctx.db, p.userId, parts.map((w) => w.id));
    // A part may sit in a space of its own, so each is started, asked for, or left by who may start builders there.
    const work = parts.filter((w) => reach.has(w.id));
    const fresh = work.filter((w) => !w.carried);
    const failed = work.filter((w) => a.starting?.[w.key]?.step === 'failed');
    const waiting = async (of: readonly EpicPart[]): Promise<string> => {
      const asked = of.filter((w) => reach.get(w.id) === 'asks');
      return asked.length ? `; ${asked.length} ${asked.length === 1 ? 'waits' : 'wait'} for a yes from ${await whoAsked(ctx, asked.map((w) => w.id))}` : '';
    };
    if (!fresh.length && failed.length) {
      await itemTransaction(ctx.db, async (tx) => {
        for (const w of failed) await giveGo(tx, p.orgId, w.id, given(await planOf(tx, w.id), false), actor);
      });
      return { status: 'done', line: `${s.key} tries again the ${failed.length === 1 ? 'part that' : `${failed.length} parts that`} could not start${await waiting(failed)}`, key: s.key };
    }
    if (!fresh.length) return { status: 'unchanged', line: `unchanged: every open part of ${s.key} is started already`, key: s.key };
    // An agent working by itself starts nothing, so it is refused below with no plan made.
    const planId = person ? await planEpic(ctx, p, s, work, key) : undefined;
    const ran = await itemTransaction(ctx.db, async (tx) => {
      const ran = planId ? await runEpicPlan(tx, p, planId, s) : undefined;
      for (const w of fresh) await giveGo(tx, p.orgId, w.id, given(await planOf(tx, w.id), false), actor);
      return ran;
    });
    const left = parts.length - work.length;
    const others = `${await waiting(fresh)}${left ? `; ${left} ${left === 1 ? 'is' : 'are'} not yours to start` : ''}${ran ? `; it runs as the plan ${planName(ran)}, and its review comes when all of it is done` : ''}`;
    const mine = fresh.filter((w) => reach.get(w.id) === 'starts');
    if (!mine.length) return { status: 'done', line: `${s.key} is an epic, so its work is asked for, never the epic${others}`, key: s.key };
    const asked = mine.filter((w) => w.asked).length;
    const free = mine.filter((w) => !w.waits && !w.asked).length;
    const rest = mine.length - free - asked;
    const held = rest ? `, and ${rest === 1 ? 'one starts' : `${rest} start`} as what ${rest === 1 ? 'it waits' : 'they wait'} on ships` : '';
    const stuck = asked ? `; ${asked} ${asked === 1 ? 'has an open ask, and starts' : 'have open asks, and start'} once a person answers` : '';
    const now = a.queue ? `are first in line: ${a.queue.why.split('. ')[0]}` : `${free === 1 ? 'starts' : 'start'} now, each with a builder of its own`;
    return { status: 'done', line: `${s.key} is an epic, so its work starts, never the epic: ${free} of its ${mine.length} open ${mine.length === 1 ? 'part' : 'parts'} ${now}${held}${stuck}${others}`, key: s.key };
  }
  const go = await itemTransaction(ctx.db, async (tx) => {
    // Read again with the item held, so nothing lands between the check and the start.
    if (p.seen !== undefined) await refuseStart(tx, p, actor, (await stateById(tx, s.id, true)) ?? s);
    await answerRetry(tx, p.orgId, s.id, actor);
    return (await giveGo(tx, p.orgId, s.id, given(plan?.id, past), actor))?.go;
  });
  const where = plan ? ` in ${plan.title}` : '';
  if (a.ask) return { status: 'done', line: `${s.key} waits for a yes: only ${a.ask.who} may start builders in ${a.ask.space}, and is asked now. It starts in the name of whoever says yes`, key: s.key };
  // An open ask holds the start until it is answered, and the answer names each: no builder opens before that.
  const asks = ((await stateById(ctx.db, s.id))?.questions ?? []).filter((q) => !q.gate && !q.approval);
  if (asks.length) return { status: 'done', line: `${s.key} is started${where}, and held: no builder opens until ${asks.length === 1 ? 'its open ask is' : `each of its ${asks.length} open asks is`} answered or withdrawn: ${asks.map(askName).join('; ')}`, key: s.key };
  const held = anyway === 'after' && a.warnings.some((w) => w.id === 'waits');
  const line = held ? `${s.key} starts once what it waits on is done${where}` : a.queue ? `${s.key} is first in line${where}: ${a.queue.why.split('. ')[0]}, and it starts the moment that lets go` : `${s.key} starts now${where}${past ? ', past what it waits on' : ''}`;
  // The answer says where it runs: an agent that starts an item for a sandbox reads at once that it went to a machine.
  const on = seatOf(go);
  const place = on === MACHINE ? await machineOf(ctx, p.orgId, from, p) : `the agent ${go?.builder ?? on}`;
  const deaf = await unheard(ctx.db, { orgId: p.orgId, by: p.userId, ...(from ? { from } : {}), seat: on, scope: s.scope, builder: false });
  return { status: 'done', line: [line, ...(place ? [`it runs on ${place}`] : []), ...(deaf ? [deaf] : [])].join('; '), key: s.key };
}

/** An open ask in few words: what kind it is, and its title. */
function askName(q: Question): string {
  return `the ${q.step ? 'step' : 'question'} "${askTitle(q)}"`;
}

/** Who may say yes to a start of these items, across their spaces, in a sentence's words. */
async function whoAsked(ctx: AppContext, ids: readonly string[]): Promise<string> {
  const spaces = (await ctx.db.query<{ ws: string }>('select distinct workspace_id as ws from items where id = any($1::text[])', [[...ids]])).map((r) => r.ws);
  return [...new Set([...(await whoStarts(ctx.db, spaces)).values()].map((y) => y.who))].join(', and ');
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
  // Whoever may neither start nor ask for it gives it no go to pause: nothing started it, so nothing does.
  const gives = plan !== undefined && (await startReach(ctx.db, p.userId, [s.id])).has(s.id);
  await itemTransaction(ctx.db, async (tx) => {
    if (gives) await giveGo(tx, p.orgId, s.id, { by: p.userId, ...(from ? { from } : {}), plan }, actorOf(p));
    await keepGo(tx, p.orgId, s.id, { paused: true }, actorOf(p));
  });
  return true;
}

/** A put that may carry a start, or a plan's Work it out again: the fields it changes first, then the act on the item it names. */
export async function putOrStart(ctx: AppContext, p: Principal, input: PutInput & { readonly start?: true | 'anyway' | 'now' | 'after' | DayPick | undefined; readonly workout?: true | undefined; readonly words?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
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
  // A start with a day puts it off to that day, in a plan that starts then (plan-day.ts).
  if (typeof start === 'object') return putOff(ctx, p, rest.item, start, key);
  return startItem(ctx, p, rest.item, start === 'now' || start === 'after' ? start : start === 'anyway', key, words);
}

/** Whether a builder takes this kind of item, so a person may start it. */
export const startsWork = (f: Pick<Found, 'kind'>): boolean => builderTakes(f.kind.definition.root);

/** Whether a press on this item does something (VAN-3211): it starts a builder, or asks someone who may (VAN-2045). Anyone who may change an open item a builder takes, never a module's own app. */
export const buildsFor = (p: Pick<Principal, 'module'>, f: Found): boolean => startsWork(f) && !p.module && f.caller.role === 'author' && !f.locked && !f.managed && !f.bundled && f.item.class !== 'done' && f.item.class !== 'parked';
