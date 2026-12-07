/**
 * The live run on an item (VAN-3065). A runtime reports its run as it
 * goes: it starts, each step, and its end, in one shape for every runtime
 * (ORC-4007). A person answers a question with one of its options, and
 * retries, refines, or withdraws a run that ended asking for them. Each is
 * an item event through the one append, so it goes onto the broker as
 * every item event does, and the runtime hears it there.
 */
import { tickedAct } from '../desk/acts.ts';
import { pinOf } from './footing-read.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent, runOf } from '../auth/principal.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { maybe, type Db } from '../db/db.ts';
import { classOf } from './kinds.ts';
import { checkMove, membersOf, namedBy } from './gate.ts';
import { findItem, requireAuthor, requireNotManaged } from './access.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { bodyOf } from './read.ts';
import { groundOf } from './ground.ts';
import { runTicks } from './criteria.ts';
import { NEEDS_SOMEONE, NEXT_ROUND, NOTE_MAX, RUN_ACTS, RUN_OUTCOMES, RUN_TEXT_MAX, STEP_STATUSES, needsSomeone, type EventData, type RunAct } from './state.ts';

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
    summary: z.string().trim().min(1).max(RUN_TEXT_MAX).optional(),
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

/** The question an item waits on, when the newest move made it wait for one: its words and the answers it offers. */
export async function questionOf(db: Db, itemId: string, state: string): Promise<{ readonly note: string; readonly options: readonly string[] } | undefined> {
  const m = await maybe<{ data: Extract<EventData, { type: 'moved' }> }>(db, "select data from item_events where item_id = $1 and type in ('moved', 'restated', 'mirrored') order by position desc limit 1", [itemId]);
  const d = m?.data;
  return d && d.type === 'moved' && d.question && d.to === state ? { note: d.note ?? '', options: d.options ?? [] } : undefined;
}

/**
 * A person answers the question an item waits on: with one of the answers
 * it offers, with words, or both. The item moves back to the state it was
 * asked from, which resumes the run, or starts its next round.
 */
export async function answerQuestion(ctx: AppContext, p: Principal, ref: string, input: { readonly option?: string | undefined; readonly text?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('a person answers a question; an agent asks one');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const words = input.text?.trim() || undefined;
  if (!input.option && !words) throw badRequest('an answer picks one of the answers offered (option), or says words (text), or both');
  if (words && words.length > NOTE_MAX) throw badRequest(`an answer is at most ${NOTE_MAX} characters; attach a longer text as a file`);
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  const ground = await groundOf(ctx, f.item);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const q = await questionOf(tx, s.id, s.state);
    if (!q) throw new HttpError(409, `${s.key} waits on no question; write a note instead`);
    if (input.option !== undefined && !q.options.includes(input.option)) throw badRequest(`${s.key}'s question offers ${q.options.length ? q.options.join(', ') : 'no answers to pick; answer it in words'}`);
    const to = s.enteredFrom;
    if (!to || !def.moves.some((m) => m.from === s.state && m.to === to)) throw new HttpError(409, `${s.key}'s lifecycle draws no move back from ${s.state} to ${to ?? 'where it was asked'}; move it where the work goes on, with your answer as its note`);
    const note = [input.option, words].filter(Boolean).join(': ');
    const gate = checkMove(def, s, to, f.caller, members, { note, ground });
    if (!gate.ok) throw new HttpError(409, `${s.key} did not move: ${gate.why}`, { open: gate.open, say: gate.say });
    return { events: [{ id: s.id, data: { type: 'moved', from: s.state, to, class: classOf(def, to)!, note, ...(input.option !== undefined ? { answer: input.option } : {}), ...(gate.move.approval ? { pin: await pinOf(tx, p.orgId, s) } : {}) } }], line: `${s.key} answered${input.option ? `: ${input.option}` : ''}, back in ${to}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** Each act on a run, said done. */
export const ACTED: Readonly<Record<RunAct, string>> = { retry: 'retried', refine: 'refined', withdraw: 'withdrawn' };

/**
 * A person acts on a run that ended asking for them (VAN-3065): retry it,
 * refine it (a note to its next round, then retry), or withdraw it. Each is
 * an event on the item, and goes onto the broker for the runtime.
 */
export async function actOnRun(ctx: AppContext, p: Principal, ref: string, act: RunAct, text: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('a person retries, refines, or withdraws a run; its runtime decides nothing of it alone');
  if (!RUN_ACTS.includes(act)) throw badRequest(`a run is retried, refined, or withdrawn: ${RUN_ACTS.join(', ')}`);
  const words = text?.trim() || undefined;
  if (act === 'refine' && !words) throw badRequest('refine says what the next round should do differently (text)');
  if (act !== 'refine' && words) throw badRequest('only refine carries words; write a note to the run for anything else');
  if (words && words.length > NOTE_MAX) throw badRequest(`a refinement is at most ${NOTE_MAX} characters; attach a longer text as a file`);
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    if (!needsSomeone(s.live)) throw new HttpError(409, s.live ? `${s.key}'s run ${s.live.run} ${s.live.outcome === null ? 'still works' : s.live.acted ? `was already ${ACTED[s.live.acted]}` : `ended ${s.live.outcome}`}, so it asks for nobody` : `${s.key} has no run`);
    const run = s.live!.run;
    const events: { id: string; data: EventData }[] = [...(words ? [{ id: s.id, data: { type: 'noted' as const, text: words, to: NEXT_ROUND } }] : []), { id: s.id, data: { type: 'run-acted', run, act } }];
    return { events, line: `run ${run} on ${s.key} ${act === 'refine' ? 'refined, and retried' : ACTED[act]}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
