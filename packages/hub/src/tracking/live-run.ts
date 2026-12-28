/**
 * The live run on an item (VAN-3065). A runtime reports its run as it
 * goes: it starts, each step, and its end, in one shape for every runtime
 * (ORC-4007). A person retries, refines, or withdraws a run that ended
 * asking for them. Each is
 * an item event through the one append, so it goes onto the broker as
 * every item event does, and the runtime hears it there.
 */
import { onlyStarters } from './start-asks.ts';
import { agentAct, usedGrant } from '../grants/write.ts';
import { tooLongError } from '@vantage/model/too-long';
import { tooLong } from '@vantage/model/too-long';
import { tickedAct } from '../desk/acts.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent, runOf } from '../auth/principal.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { membersOf, namedBy } from './gate.ts';
import { findItem, requireAuthor } from './access.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { bodyOf } from './read.ts';
import { runTicks } from './criteria.ts';
import { NEEDS_SOMEONE, NEXT_ROUND, NOTE_MAX, RUN_ACTS, RUN_OUTCOMES, RUN_TEXT_MAX, RUN_TEXT_RULE, STEP_STATUSES, needsSomeone, type EventData, type RunAct } from './state.ts';

const line = z.string().trim().min(1).max(300);
const links = z.array(line).max(50);
const runId = z.string().trim().regex(/^[\w:.-]{1,120}$/, 'a run id is letters, digits, and : . _ -');

/** What a runtime reports, one event at a time. Its run is the one it names, or the run its session sends. */
export const RunReportSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('started'), run: runId.optional(), runtime: z.string().trim().min(1).max(60), agent: line.optional(), stage: line.optional(), lane: line.optional(), round: z.number().int().min(1).max(10_000).optional(), trigger: z.string().trim().min(1).max(40).default('event') }).strict(),
  z.object({ event: z.literal('stepped'), run: runId.optional(), step: line, status: z.enum(STEP_STATUSES), links: links.optional() }).strict(),
  z.object({
    event: z.literal('ended'),
    run: runId.optional(),
    outcome: z.enum(RUN_OUTCOMES),
    retry: z.boolean().optional(),
    summary: z.string().trim().min(1).max(RUN_TEXT_MAX, tooLongError('summary', RUN_TEXT_RULE)).optional(),
    commits: links.optional(),
    pulls: links.optional(),
    pipelines: links.optional(),
    tests: z.object({ passed: z.number().int().min(0), failed: z.number().int().min(0) }).strict().optional(),
    evidence: z.array(z.object({ line: z.string().trim().min(1).max(500), proof: links }).strict()).max(50).optional(),
    files: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    report: z.string().trim().min(1).max(100).optional(),
    seconds: z.number().min(0).max(31_536_000).optional(),
    cost: z.object({ amount: z.number().min(0), currency: z.string().regex(/^[A-Z]{3}$/), tokens: z.number().int().min(0).optional() }).strict().optional(),
  }).strict(),
]);
export type RunReport = z.output<typeof RunReportSchema>;

/** The fields a report set, leaving out the ones it did not: an event holds only the values it set. */
/** What a run's end did to its item's criteria, as its history line says it. */
function tickLine(met: readonly EventData[], key: string): string {
  const n = met.filter((m) => m.type === 'ticked').length;
  const open = met.length - n;
  const parts = [...(n ? [`its evidence met ${n === 1 ? 'a criterion' : `${n} criteria`}`] : []), ...(open ? [`it opened ${open === 1 ? 'a criterion' : `${open} criteria`} again that it did not prove`] : [])];
  return parts.length ? `; ${parts.join(', and ')} (${key}#criteria)` : '';
}

function given<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

/** A runtime reports its run on an item: an agent or a module that writes it, never a person. */
export async function reportRun(ctx: AppContext, p: Principal, ref: string, report: RunReport, key: string | undefined): Promise<WriteAnswer> {
  if (!isAgent(p) && !p.module) throw forbidden("a runtime reports a run, as its agent or its module; a person writes a note to the run instead");
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (report.event === 'ended' && report.report !== undefined && !report.files?.includes(report.report)) throw badRequest(`report names ${report.report}, which is not one of the run's files; name it in files too`);
  const run = report.run ?? (p.run || p.session || (p.agent ? runOf(p) : undefined));
  if (!run) throw badRequest('name the run: run, or the run header your session sends');
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const body = report.event === 'ended' && report.evidence?.length ? await bodyOf(ctx, f.item) : '';
  let ticked = false;
  const out = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const live = s.live;
    let data: EventData;
    let met: EventData[] = [];
    let said: string;
    if (report.event === 'started') {
      const { event: _event, run: _run, round, runtime, trigger, ...rest } = report;
      const n = round ?? (live ? live.round + 1 : 1);
      data = { type: 'run-started', run, runtime, trigger, round: n, ...given(rest) };
      said = `run ${run} started on ${s.key}, round ${n}${rest.stage ? `, ${rest.stage}` : ''}`;
    } else {
      if (live?.run !== run) throw new HttpError(409, `${s.key}'s newest run is ${live ? live.run : 'none'}, not ${run}; report its start first`);
      if (live.outcome !== null) throw new HttpError(409, `run ${run} on ${s.key} already ended ${live.outcome}`);
      if (report.event === 'stepped') {
        const { event: _event, run: _run, step, status, ...rest } = report;
        data = { type: 'run-stepped', run, step, status, ...given(rest) };
        said = `run ${run} on ${s.key}: ${step} ${status}`;
      } else {
        const { event: _event, run: _run, outcome, cost, ...rest } = report;
        data = { type: 'run-ended', run, outcome, ...given(rest), ...(cost ? { cost: { amount: cost.amount, currency: cost.currency, ...(cost.tokens !== undefined ? { tokens: cost.tokens } : {}) } } : {}) };
        met = runTicks(body, s.ticks, rest.evidence, run);
        ticked = met.some((m) => m.type === 'ticked');
        said = `run ${run} on ${s.key} ended ${outcome}${NEEDS_SOMEONE.includes(outcome) ? `; it asks for a person${rest.retry === false ? ', and trying again will not help' : ''}` : ''}${tickLine(met, s.key)}`;
      }
    }
    return { events: [{ id: s.id, data }, ...met.map((m) => ({ id: s.id, data: m }))], line: said, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
  if (ticked && out.status === 'done') await tickedAct(ctx, p, f.item);
  return out;
}

/** Each act on a run, said done. */
export const ACTED: Readonly<Record<RunAct, string>> = { retry: 'retried', refine: 'refined', withdraw: 'withdrawn' };

/**
 * A person acts on a run that ended asking for them (VAN-3065): retry it,
 * refine it (a note to its next round, then retry), or withdraw it. Each is
 * an event on the item, and goes onto the broker for the runtime.
 */
export async function actOnRun(ctx: AppContext, p: Principal, ref: string, act: RunAct, text: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  const grant = await agentAct(ctx, p, 'run', 'a person retries, refines, or withdraws a run; its runtime decides nothing of it alone');
  if (!RUN_ACTS.includes(act)) throw badRequest(`a run is retried, refined, or withdrawn: ${RUN_ACTS.join(', ')}`);
  const words = text?.trim() || undefined;
  if (act === 'refine' && !words) throw badRequest('refine says what the next round should do differently (text)');
  if (act !== 'refine' && words) throw badRequest('only refine carries words; write a note to the run for anything else');
  if (words && words.length > NOTE_MAX) throw badRequest(tooLong('refinement', words.length, `a refinement is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  // Another round is a start (VAN-2045), but for the person's own session on work they picked up themselves.
  const go = f.item.go;
  if (act !== 'withdraw' && !(go?.walkIn && go.by === p.userId)) await onlyStarters(ctx.db, p, f.item.workspaceId, `has ${f.item.key} tried again`, 'Press Start on it to ask them');
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const answer = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    if (!needsSomeone(s.live)) throw new HttpError(409, s.live ? `${s.key}'s run ${s.live.run} ${s.live.outcome === null ? 'still works' : s.live.acted ? `was already ${ACTED[s.live.acted]}` : `ended ${s.live.outcome}`}, so it asks for nobody` : `${s.key} has no run`);
    const run = s.live!.run;
    const events: { id: string; data: EventData }[] = [...(words ? [{ id: s.id, data: { type: 'noted' as const, text: words, to: NEXT_ROUND } }] : []), { id: s.id, data: { type: 'run-acted', run, act } }];
    return { events, line: `run ${run} on ${s.key} ${act === 'refine' ? 'refined, and retried' : ACTED[act]}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
  await usedGrant(ctx, p, grant, `${ACTED[act]} the run on ${f.item.key}`);
  return answer;
}
