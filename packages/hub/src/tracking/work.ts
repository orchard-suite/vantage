/**
 * An agent's forms of the verbs (VAN-3010, VAN-2009): claim and renew are
 * forms of hold, and finish of release. A claim belongs to one
 * run. A second run is refused while the first claim lives, even when both
 * act for the same person; a call from the same run renews it.
 */
import { tooLong } from '@vantage/model/too-long';
import { accessibleWorkspaces } from '../authz.ts';
import { isStale, movedLines, movedUnder, staleCard } from './footing-read.ts';
import { orphanHint } from './facts.ts';
import type { AppContext } from '../context.ts';
import { runOf, type Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { HttpError, badRequest } from '../http.ts';
import { classOf, onScale, rootOf } from './kinds.ts';
import { attests, checkMove, membersOf, namedBy, passes } from './gate.ts';
import { meantState } from './move-word.ts';
import { groundOf } from './ground.ts';
import { gradeOfMove } from './grade.ts';
import { isProofClose } from './proof-close.ts';
import { CLAIM_MINUTES, RUN_TEXT_MAX, RUN_TEXT_RULE, type EventData, type ItemState, type RunRecord } from './state.ts';
import { findItem, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { clockOf } from '../day.ts';
import { actorOf, commit, repeat, type WriteAnswer } from './write.ts';
import { claimedBy } from './fence.ts';
import { handoutOf, keepHandout, type HandOutInput } from './handout.ts';
import { claimHolds, freesText, holderText, runBeats } from './liveness.ts';
import { resumeCard } from './resume.ts';
import { builtOn } from './built-on.ts';
import { sameSession } from './wake.ts';
import { wakeHolds } from './wake-hold.ts';
import { budgetStop } from './budget.ts';
import { builderTakes } from './go.ts';
import { beganOf, endedOf } from './began.ts';
import { beatClaims } from './store.ts';
import { meterFiled, meterRun, metered, sittingSince } from './meter.ts';
import { bandOf, bandText } from './size-scale.ts';
import { usualSizes, usualText } from './sizes.ts';
import { handedText, handoutGos } from './go-handout.ts';
import { giveWalkIn, heldRefusal, walkInOf } from './walk-in.ts';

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
 * `began` is when the work started, for work a session did before it had
 * an item (VAN-3169); the hold is read from then.
 */
export async function claim(ctx: AppContext, p: Principal, ref: string, minutes: number | undefined, key: string | undefined, handout?: HandOutInput, estimate?: number, began?: string): Promise<WriteAnswer> {
  requirePerson(p, 'a claim');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  // The run's handout rides on a claim (VAN-3074), usually its first; it lands with the claim or not at all.
  const given = handout ? await handoutOf(ctx, p, handout) : undefined;
  const actor = actorOf(p);
  if (given && !actor.run) throw badRequest("a handout belongs to an agent's run; a person's own claim has none");
  const f = await findItem(ctx, p, ref);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  requireWorker(f, members);
  const mins = Math.min(Math.max(1, minutes ?? CLAIM_MINUTES), 240);
  // On the scale of agent time the estimate is the size: the claim sets the band that holds it, and refuses work past six hours (VAN-3174).
  const banded = estimate !== undefined && onScale(f.kind.definition) ? bandOf(estimate) : undefined;
  // An agent at its budget, or its routine's, takes no new item; the run that holds one keeps it (VAN-3054).
  if (!(f.item.claim && claimedBy(f.item.claim, p))) {
    const stop = await budgetStop(ctx, p, builderTakes(rootOf(f.kind.definition)) ? f.item.workspaceId : undefined);
    if (stop) throw new HttpError(409, `${f.item.key} not claimed: ${stop}; note on each item you hold what you did so far, and stop. Your owner is told.`);
  }
  // A session's claim on work no go holds is a walk-in (VAN-3172): past its program's walk-in limit it waits, with its go held.
  const walk = await walkInOf(ctx, p, f, !!given?.items?.length || !!given?.query);
  if (walk.kind === 'held') {
    await giveWalkIn(ctx, p, f, walk).catch((err: unknown) => ctx.log.warn('go.walk-in.failed', { item: f.item.key, error: err as Error }));
    throw heldRefusal(f.item.key, walk.why);
  }
  // The run that takes an item reads what the work it waited on left for it (VAN-3211); read before the write's transaction opens.
  const builtLines = await builtOn(ctx, p, f.item);
  // An estimate is answered with what its size took before, so the next one is nearer (VAN-3174).
  const usual = banded ? usualText(banded, await usualSizes(ctx, p, { id: f.kind.id, definition: f.kind.definition })) : '';
  const answer = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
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
    const run = runOf(p);
    if (began !== undefined && s.claim && holds && claimedBy(s.claim, p)) throw badRequest(`${s.key} is yours already: began goes with the claim that takes an item, for work done before it`);
    const since = await beganOf(tx, p.orgId, actor.run ?? undefined, began);
    // A wait an agent run made is resumed by that run's session (ORC-1021): another agent run waits until the wake's hold ends.
    const waited = s.resume?.woke ? s.resume : s.waiter;
    const same = !!waited && (await sameSession(tx, p.orgId, waited.run, run));
    if (waited && p.agent && !same && (s.resume?.woke ? await wakeHolds(tx, p.orgId, s.resume.run, s.resume.until) : true)) {
      const agent = (await agentLabels(tx, [waited.agentId])).get(waited.agentId) ?? 'its agent';
      throw new HttpError(409, s.resume?.woke ? `${s.key} is held for the session of ${agent} that waited on it to resume; a new session may claim it once that session is gone, and vantage_queue offers it then` : `${s.key} waits on what a session of ${agent} asked for, and that session resumes it when the wait ends`);
    }
    if (s.resume && !s.resume.woke && Date.parse(s.resume.until) > Date.now() && s.resume.agentId !== p.agent?.id) {
      const agent = (await agentLabels(tx, [s.resume.agentId])).get(s.resume.agentId) ?? 'its agent';
      throw new HttpError(409, `${s.key} is held for ${agent} to resume until ${clockOf(s.resume.until)}; vantage_queue offers it again then`);
    }
    const events: { id: string; data: EventData }[] = [];
    // A claim that no longer holds ends with how it ended, so the history says the run before stopped (VAN-3080).
    if (s.claim && !holds && !claimedBy(s.claim, p)) events.push({ id: s.id, data: { type: 'released', userId: s.claim.userId, how: Date.parse(s.claim.until) <= Date.now() ? 'lapsed' : 'lost' } });
    // After a wake, the history says whether the session that waited resumed the item or a new one took it.
    const after = s.resume?.woke ? { after: { run: s.resume.run, how: same ? ('resumed' as const) : ('taken' as const) } } : {};
    events.push({ id: s.id, data: { type: 'claimed', userId: p.userId, until: until(mins), agentId: p.agent?.id ?? null, run, ...(estimate !== undefined ? { estimate: estimate * 60 } : {}), ...(since ? { began: since } : {}), ...after } });
    const resized = banded !== undefined && s.labels['size'] !== banded;
    if (resized) events.push({ id: s.id, data: { type: 'changed', labels: { size: banded } } });
    if (given) await keepHandout(tx, p.orgId, actor, given);
    // A run taking a claim it did not hold reads where the run before stopped; renewing its own reads nothing new.
    const mine = !!s.claim && claimedBy(s.claim, p);
    const card = mine ? '' : await resumeCard(tx, s.id, run);
    const built = mine ? '' : builtLines.map((b) => `\nBuilt on ${b}`).join('');
    const term = (await runBeats(tx, p.orgId, run)) ? 'while your session beats' : `for ${mins} minutes; any call you make on it renews the claim`;
    return { events, line: `${s.key} is claimed by you ${term}${resized ? `; sized ${bandText(banded)}, from your estimate` : ''}${usual ? `; ${usual}` : ''}; note only what a teammate needs (guide#notes-on-an-item)${given ? `; run ${actor.run} keeps its handout (runs/${actor.run})` : ''}${card}${built}`, key: s.key, named };
  });
  if (answer.status === 'repeat' || !actor.run) return answer;
  if (walk.kind === 'open') {
    // The claim holds either way: a walk-in go that could not be given is logged, never a lost claim.
    const given = await giveWalkIn(ctx, p, f, walk).then(
      () => true,
      (err: unknown) => (ctx.log.warn('go.walk-in.failed', { item: f.item.key, error: err as Error }), false),
    );
    return given ? { ...answer, line: `${answer.line}; it runs as a walk-in, outside the program's planned work` } : answer;
  }
  // The handout's items each get a go (VAN-3172 point 2), once the claim that carried it holds.
  if (!given) return answer;
  const gos = await handoutGos(ctx, p, given);
  const said = handedText(gos);
  return said ? { ...answer, line: `${answer.line}; ${said}` } : answer;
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
  readonly run: Omit<RunRecord, 'ended'>;
  /** When the work was over, for work a session did before it had an item (VAN-3169): `turn`, or an instant. */
  readonly ended?: string | undefined;
}

/** Ends a run in one call: its run record, its move, and letting the item go, each its own event. */
export async function finish(ctx: AppContext, p: Principal, ref: string, input: FinishInput, key: string | undefined): Promise<WriteAnswer> {
  requirePerson(p, 'finishing a run');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const sent = input.run;
  if (!sent.summary.trim()) throw badRequest('a run record says what the run did');
  const long = sent.summary.length > RUN_TEXT_MAX ? ['summary', sent.summary.length] as const : (sent.handoff?.length ?? 0) > RUN_TEXT_MAX ? ['handoff note', sent.handoff?.length ?? 0] as const : undefined;
  if (long) throw badRequest(tooLong(long[0], long[1], RUN_TEXT_RULE));
  if (sent.proof.length > 20 || sent.proof.some((x) => x.length > 300)) throw badRequest('a run names at most 20 pieces of proof, each a short address or link');
  const f = await findItem(ctx, p, ref);
  // The meter times the run from when its work on the item began, which only the hub knows (VAN-3124).
  const run = runOf(p);
  const filed = await endedOf(ctx.db, p.orgId, actorOf(p).run ?? undefined, f.item.id, input.ended);
  const r = metered(sent, filed ? await meterFiled(ctx, run, filed) : await meterRun(ctx, run, await sittingSince(ctx.db, p.orgId, run, f.item.id)));
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  const mine = !!f.item.claim && claimedBy(f.item.claim, p);
  // The claimant may finish what it took, even when its move already left the state the role was named on.
  if (!mine) requireWorker(f, members);
  const ground = await groundOf(ctx, f.item);
  const to = input.move ? meantState(def, f.item, f.caller, members, input.move) : undefined;
  const out = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (s.claim && !claimedBy(s.claim, p) && (await claimHolds(tx, p.orgId, s.claim))) throw new HttpError(409, `${s.key} is claimed by ${await holderText(tx, p, s.claim)}; the run that holds it finishes it`);
    const events: { id: string; data: EventData }[] = [{ id: s.id, data: { type: 'ran', run: { summary: r.summary.trim(), proof: r.proof, ...(r.handoff?.trim() ? { handoff: r.handoff.trim() } : {}), ...(r.seconds !== undefined ? { seconds: r.seconds } : {}), ...(filed ? { ended: filed.ended.toISOString() } : {}), ...(r.cost ? { cost: r.cost } : {}) } } }];
    let moved = '';
    if (to && to !== s.state) {
      const gate = checkMove(def, s, to, f.caller, members, { note: r.summary, ground });
      if (!gate.ok) throw new HttpError(409, `${s.key} did not finish: ${gate.why}`, { open: gate.open, say: gate.say });
      events.push({ id: s.id, data: { type: 'moved', from: s.state, to: to, class: classOf(def, to)!, note: r.summary.trim(), ...(attests(def, gate.move) ? { submits: { userId: p.userId, agentId: p.agent?.id ?? null } } : {}), ...(classOf(def, to) === 'done' ? { grade: gradeOfMove(gate.move) } : {}), ...(isProofClose(gate.move) ? { onProof: gate.move.onProof } : {}), ...(ground.open.length && passes(def, gate.move) ? { open: ground.open } : {}) } });
      moved = `, moved ${s.state} → ${to}`;
    }
    if (s.holders.includes(p.userId) || s.claim?.userId === p.userId) events.push({ id: s.id, data: { type: 'released', userId: p.userId, ...(s.claim?.userId === p.userId ? { how: 'finished' as const } : {}) } });
    return { events, line: `${s.key} run recorded${moved}, and released`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  return out.status === 'done' ? { ...out, line: `${out.line}${await orphanHint(ctx.db, f.item.id, out.key)}` } : out;
}
