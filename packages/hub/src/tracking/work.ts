/**
 * An agent's forms of the verbs (VAN-3010, VAN-2009): claim and renew are
 * forms of hold, finish of release, ask of move. A claim belongs to one
 * run. A second run is refused while the first claim lives, even when both
 * act for the same person; a call from the same run renews it.
 */
import { accessibleWorkspaces } from '../authz.ts';
import { isStale, movedLines, movedUnder, staleCard } from './footing-read.ts';
import { orphanHint } from './facts.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { runOf, type Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { HttpError, badRequest } from '../http.ts';
import { classOf } from './kinds.ts';
import { attests, checkMove, membersOf, namedBy, passes } from './gate.ts';
import { groundOf } from './ground.ts';
import { gradeOfMove } from './grade.ts';
import { CLAIM_MINUTES, QUESTION_MAX, RUN_TEXT_MAX, type Claim, type EventData, type ItemState, type RunRecord } from './state.ts';
import { findItem, requireNotManaged, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { clockOf } from '../day.ts';
import { actorOf, claimedBy, commit, repeat, type WriteAnswer } from './write.ts';
import { handoutOf, keepHandout, type HandOutInput } from './handout.ts';
import { claimHolds, freesText, holderText, runBeats } from './liveness.ts';
import { resumeCard } from './resume.ts';
import { budgetStop } from './budget.ts';
import { beatClaims } from './store.ts';

const until = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toISOString();


/**
 * Takes an item for a set time (VAN-3010). Two claims on one
 * item cannot both hold: the item's row lock orders them, and the
 * second finds the first. A claim past its end, or one whose run ended or
 * went quiet, holds nothing, and the next claim ends it with how it ended
 * (VAN-3080). After a run ends unfinished, its item is held a short time
 * for the same agent; a claim after it answers where that run stood.
 * `estimate` is the agent time in minutes the sitting was said to take,
 * kept on the claim and scored against the time it took (VAN-3124).
 */
export async function claim(ctx: AppContext, p: Principal, ref: string, minutes: number | undefined, key: string | undefined, handout?: HandOutInput, estimate?: number): Promise<WriteAnswer> {
  requirePerson(p, 'a claim');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  // The run's hand-out rides on a claim (VAN-3074), usually its first; it lands with the claim or not at all.
  const given = handout ? await handoutOf(ctx, p, handout) : undefined;
  const actor = actorOf(p);
  if (given && !actor.run) throw badRequest("a hand-out belongs to an agent's run; a person's own claim has none");
  const f = await findItem(ctx, p, ref);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  requireWorker(f, members);
  const mins = Math.min(Math.max(1, minutes ?? CLAIM_MINUTES), 240);
  // An agent at its budget, or its routine's, takes no new item; the run that holds one keeps it (VAN-3054).
  if (!(f.item.claim && claimedBy(f.item.claim, p))) {
    const stop = await budgetStop(ctx, p);
    if (stop) throw new HttpError(409, `${f.item.key} not claimed: ${stop}; note on each item you hold what you did so far, and stop. Your owner is told.`);
  }
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(f.kind.definition, x, members);
    if (s.class === 'done' || s.class === 'parked') throw new HttpError(409, `${s.key} is ${s.state}; there is no work to claim`);
    const holds = !!s.claim && (await claimHolds(tx, p.orgId, s.claim));
    if (s.claim && holds && !claimedBy(s.claim, p)) {
      throw new HttpError(409, `${s.key} is claimed by ${await holderText(tx, p, s.claim)}; vantage_queue offers it again ${await freesText(tx, p.orgId, s.claim)}`);
    }
    // An approved item whose footing moved is not taken until its owner rechecks it or shapes it again (VAN-3111).
    if (!(s.claim && claimedBy(s.claim, p)) && (await isStale(tx, s.id))) {
      const moved = movedLines(staleCard(await movedUnder({ ...ctx, db: tx }, s, new Set((await accessibleWorkspaces(tx, p)).map((x) => x.id)))), s.key);
      throw new HttpError(409, `${s.key} is stale: what it was approved against moved since. ${moved.join('; ')}. Its owner says it still holds or sends it back to be shaped; vantage_queue offers it again then`);
    }
    if (s.resume && Date.parse(s.resume.until) > Date.now() && s.resume.agentId !== p.agent?.id) {
      const agent = (await agentLabels(tx, [s.resume.agentId])).get(s.resume.agentId) ?? 'its agent';
      throw new HttpError(409, `${s.key} is held for ${agent} to resume until ${clockOf(s.resume.until)}; vantage_queue offers it again then`);
    }
    const events: { id: string; data: EventData }[] = [];
    // A claim that no longer holds ends with how it ended, so the history says the run before stopped (VAN-3080).
    if (s.claim && !holds && !claimedBy(s.claim, p)) events.push({ id: s.id, data: { type: 'released', userId: s.claim.userId, how: Date.parse(s.claim.until) <= Date.now() ? 'lapsed' : 'lost' } });
    const run = runOf(p);
    events.push({ id: s.id, data: { type: 'claimed', userId: p.userId, until: until(mins), agentId: p.agent?.id ?? null, run, ...(estimate !== undefined ? { estimate: estimate * 60 } : {}) } });
    if (given) await keepHandout(tx, p.orgId, actor, given);
    // A run taking a claim it did not hold reads where the run before stopped; renewing its own reads nothing new.
    const card = s.claim && claimedBy(s.claim, p) ? '' : await resumeCard(tx, s.id, run);
    const term = (await runBeats(tx, p.orgId, run)) ? 'while your session beats' : `for ${mins} minutes; any call you make on it renews the claim`;
    return { events, line: `${s.key} is claimed by you ${term}; note only what a teammate needs (guide#notes-on-an-item)${given ? `; run ${actor.run} keeps its hand-out (runs/${actor.run})` : ''}${card}`, key: s.key, named };
  });
}

/**
 * Keeps a claim alive. The bridge sends it while its session lives; the
 * claiming run's own calls renew too. It moves the claim's end in its row
 * and appends nothing (VAN-3121), so a renewal sent again is the same.
 */
export async function renew(ctx: AppContext, p: Principal, ref: string, _key: string | undefined): Promise<WriteAnswer> {
  const f = await findItem(ctx, p, ref);
  const moved = await beatClaims(ctx.db, { orgId: p.orgId, userId: p.userId, run: runOf(p), minutes: CLAIM_MINUTES, item: f.item.id });
  if (!moved.length) throw new HttpError(409, `you hold no claim on ${f.item.key}; take one with claim`);
  return { status: 'done', line: `${f.item.key} is claimed by you for ${CLAIM_MINUTES} more minutes`, key: f.item.key };
}

export interface FinishInput {
  /** The state to move to, through the gate. */
  readonly move?: string | undefined;
  readonly run: RunRecord;
}

/** Ends a run in one call: its run record, its move, and letting the item go, each its own event. */
export async function finish(ctx: AppContext, p: Principal, ref: string, input: FinishInput, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'finishing a run');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const r = input.run;
  if (!r.summary.trim()) throw badRequest('a run record says what the run did');
  if (r.summary.length > RUN_TEXT_MAX || (r.handoff?.length ?? 0) > RUN_TEXT_MAX) throw badRequest(`a run summary and a handoff note are at most ${RUN_TEXT_MAX} characters each; in plain words; attach a longer account as a file (guide#writing-for-a-person)`);
  if (r.proof.length > 20 || r.proof.some((x) => x.length > 300)) throw badRequest('a run names at most 20 pieces of proof, each a short address or link');
  const f = await findItem(ctx, p, ref);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  const mine = !!f.item.claim && claimedBy(f.item.claim, p);
  // The claimant may finish what it took, even when its move already left the state the role was named on.
  if (!mine) requireWorker(f, members);
  const ground = await groundOf(ctx, f.item);
  const out = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (s.claim && !claimedBy(s.claim, p) && (await claimHolds(tx, p.orgId, s.claim))) throw new HttpError(409, `${s.key} is claimed by ${await holderText(tx, p, s.claim)}; the run that holds it finishes it`);
    const events: { id: string; data: EventData }[] = [{ id: s.id, data: { type: 'ran', run: { summary: r.summary.trim(), proof: r.proof, ...(r.handoff?.trim() ? { handoff: r.handoff.trim() } : {}), ...(r.seconds !== undefined ? { seconds: r.seconds } : {}), ...(r.cost ? { cost: r.cost } : {}) } } }];
    let moved = '';
    if (input.move && input.move !== s.state) {
      const gate = checkMove(def, s, input.move, f.caller, members, { note: r.summary, ground });
      if (!gate.ok) throw new HttpError(409, `${s.key} did not finish: ${gate.why}`, { open: gate.open, say: gate.say });
      events.push({ id: s.id, data: { type: 'moved', from: s.state, to: input.move, class: classOf(def, input.move)!, note: r.summary.trim(), ...(attests(def, gate.move) ? { submits: { userId: p.userId, agentId: p.agent?.id ?? null } } : {}), ...(classOf(def, input.move) === 'done' ? { grade: gradeOfMove(gate.move) } : {}), ...(ground.open.length && passes(def, gate.move) ? { open: ground.open } : {}) } });
      moved = `, moved ${s.state} → ${input.move}`;
    }
    if (s.holders.includes(p.userId) || s.claim?.userId === p.userId) events.push({ id: s.id, data: { type: 'released', userId: p.userId, ...(s.claim?.userId === p.userId ? { how: 'finished' as const } : {}) } });
    return { events, line: `${s.key} run recorded${moved}, and released`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  return out.status === 'done' ? { ...out, line: `${out.line}${await orphanHint(ctx.db, f.item.id, out.key)}` } : out;
}

/** The most answers a question offers, and the longest one. */
export const OPTIONS_MAX = 8;
export const OPTION_MAX = 120;

/** A question's options, checked: two to eight distinct answers of a line each; none when it offers none. */
export function optionsOf(options: readonly string[] | undefined): readonly string[] | undefined {
  if (options === undefined || options.length === 0) return undefined;
  const out = options.map((o) => o.trim());
  if (out.length < 2 || out.length > OPTIONS_MAX) throw badRequest(`a question offers 2 to ${OPTIONS_MAX} answers, or none`);
  if (out.some((o) => !o || o.length > OPTION_MAX || o.includes('\n'))) throw badRequest(`each answer a question offers is one line of 1 to ${OPTION_MAX} characters`);
  if (new Set(out).size !== out.length) throw badRequest('the answers a question offers differ from each other');
  return out;
}

/** A Markdown link with its name, which a question may carry; any other web address in it is bare. */
const NAMED_LINK = /\[[^\]\n]+\]\(\s*<?https?:\/\/[^)\s]+>?(?:\s+"[^"]*")?\s*\)/g;

/** A question a person reads on the Desk is short and shaped, and names its links (VAN-0009); the refusal names the topic that says how. */
export function plainQuestion(q: string): void {
  if (q.length > QUESTION_MAX) throw badRequest(`a question is at most ${QUESTION_MAX} characters: the ask in bold with its link, what it does, its risk, and what happens next, in short paragraphs; put the detail in a note or a file (guide#writing-for-a-person)`);
  if (/https?:\/\//.test(q.replace(NAMED_LINK, ''))) throw badRequest('a question names each link, as [the dashboard](https://...), never a bare address (guide#writing-for-a-person)');
}

/** A run in the catalog, by its page or its link target. */
const CATALOG_RUN = /\/actions\/runs\/[A-Za-z0-9_-]+|\brun:[a-z][a-z0-9-]*#[A-Za-z0-9_-]+/;

/** An approval or a run in the catalog is waited on, never asked about (ORC-1019): the person decides it once, where it is. */
export function refuseRunQuestion(q: string): void {
  if (CATALOG_RUN.test(q)) throw badRequest('a question may not ask a person to decide a run in the catalog: link the item waits-on run:<catalog>#<id> and let it go; the person decides the run in their Inbox, and the item goes on when it ends (guide#waiting-on-a-run)');
}

/** Asks a person on the item: it moves to the state where its lifecycle waits for an answer, carrying the question and the answers it offers, when it offers some (VAN-3065). */
export async function ask(ctx: AppContext, p: Principal, ref: string, question: string, key: string | undefined, options?: readonly string[]): Promise<WriteAnswer> {
  requirePerson(p, 'asking on an item');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const q = question.trim();
  if (!q) throw badRequest('a question has words');
  plainQuestion(q);
  refuseRunQuestion(q);
  const offered = optionsOf(options);
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  const ground = await groundOf(ctx, f.item);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const waits = def.states.filter((x) => x.waits).map((x) => x.id);
    const to = def.moves.find((m) => m.from === s.state && waits.includes(m.to))?.to;
    if (!to) throw new HttpError(409, `${s.key}'s lifecycle draws no move from ${s.state} to a state that waits for a person; note the question instead`);
    const gate = checkMove(def, s, to, f.caller, members, { note: q, ground });
    if (!gate.ok) throw new HttpError(409, `${s.key} did not move: ${gate.why}`, { open: gate.open, say: gate.say });
    return { events: [{ id: s.id, data: { type: 'moved', from: s.state, to, class: classOf(def, to)!, note: q, question: true, ...(offered ? { options: offered } : {}) } }], line: `${s.key} waits in ${to} for an answer${offered ? `: ${offered.join(', ')}` : ''}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}
