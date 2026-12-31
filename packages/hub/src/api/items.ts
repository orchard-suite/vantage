/**
 * Tracked items over HTTP (VAN-5001): nine verbs, the same
 * service the agent tools and the work pages call. Every write carries an
 * Idempotency-Key: sent twice, it answers the same and changes nothing the
 * second time. An item is named by its key (VAN-12) or by its kind and the
 * caller's own key (VAN:forms/1842, encoded in the path).
 */
import { QuestionFieldsSchema } from '@vantage/mcp';
import { ASKS } from '../tracking/question-shape.ts';
import { tooLongError } from '@vantage/model/too-long';
import { snooze, unsnooze } from '../desk/snooze.ts';
import { mediaType } from '@vantage/connectors';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocumentById } from './common.ts';
import { badRequest, BUNDLE_POLICY, HttpError } from '../http.ts';
import { findItem, findReadable, requireNotStake } from '../tracking/access.ts';
import { fileHref, previewOf, previewType } from '../tracking/file-preview.ts';
import { storedFile } from '../tracking/item-pages.ts';
import { PUBLIC_FIELDS, publicView } from '../tracking/public-view.ts';
import { bodyOf, cardOf, changes, describeKind, find, get, history, kindsFor, notes, planOf } from '../tracking/read.ts';
import { DUE_FILTERS, type DueFilter } from '../tracking/due.ts';
import { FACTS, factNamed } from '../tracking/facts.ts';
import { detach } from '../tracking/detach.ts';
import { attach, hold, link, move, note, put, release, watch, type WriteAnswer } from '../tracking/write.ts';
import { abort } from '../tracking/abort.ts';
import { putOrStart } from '../tracking/start.ts';
import { claim, finish, renew } from '../tracking/work.ts';
import { ask, ASK_SHAPE, asks, withdrawQuestion } from '../tracking/questions.ts';
import { Picture } from '../page-comments/picture.ts';
import { PICTURES_PER_ANSWER } from '../tracking/answer-pictures.ts';
import { answerCard } from '../sprout/start-card.ts';
import { SECRET_MAX, storeSecret } from '../tracking/step-secret.ts';
import { lookAtSteps } from '../tracking/step-checks.ts';
import { actOnRun, reportRun, RunReportSchema } from '../tracking/live-run.ts';
import { RUN_ACTS } from '../tracking/state.ts';
import { queue } from '../tracking/queue.ts';
import { measure } from '../tracking/measure.ts';
import { attest } from '../tracking/attest.ts';
import { setConfidence } from '../tracking/confidence.ts';
import { keepCheckpoint } from '../tracking/checkpoint.ts';
import { CONFIDENCES } from '../tracking/goal-owner.ts';
import { discard, restore } from '../tracking/discard.ts';
import { holds } from '../tracking/recheck.ts';
import { reshape } from '../tracking/reshape.ts';
import { showcase } from '../tracking/showcase.ts';
import { tick } from '../tracking/tick.ts';
import { markStarter, stamp } from '../tracking/stamp.ts';
import { editNote, retractNote } from '../tracking/note-fix.ts';
import { suggest } from '../tracking/suggest.ts';
import { align } from '../tracking/align.ts';
import { MARKS } from '../tracking/footing.ts';
import { isGoal, readingsOf } from '../tracking/goal.ts';
import { goalsView } from '../tracking/goals-view.ts';
import { mapOf } from '../tracking/scope-map.ts';
import { dayOf } from '../day.ts';
import { MINE_PAGE } from '../tracking/mine.ts';
import { openWork } from '../desk/held.ts';
import { movesAnswer } from '../desk/moves-answer.ts';
import { importRoadmap } from '../tracking/import.ts';
import { roadmapOf } from '../tracking/roadmap-view.ts';
import { runQuery } from '../tracking/query-read.ts';
import { ImportBody, runImport } from '../tracking/import-verb.ts';
import { endedOf } from '../tracking/ended.ts';
import { pick, CARD_FIELDS, ROW_FIELDS } from '../tracking/fields.ts';
import { STATE_CLASSES } from '@vantage/model';
import { listApps, registerApp } from '../tracking/apps.ts';
import { askedBy } from '../tracking/asked.ts';
import { erase, loadKind } from '../tracking/admin.ts';
import { maybe } from '../db/db.ts';
import type { KindDef } from '../tracking/kinds.ts';

/** A field set only when it has a value, so a query leaves out what it was not asked. */
const opt = <T,>(v: T | undefined, k: string): Record<string, T> => (v === undefined || v === '' ? {} : { [k]: v });

const Labels = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
const BodyEdit = z.object({ old: z.string().min(1), new: z.string() }).strict();
// A place puts an item in order among its kind in its worked-out horizon (VAN-3211). With plan, it is the place in that plan.
const Place = z.union([z.enum(['first', 'last']), z.object({ before: z.string().min(1) }).strict(), z.object({ after: z.string().min(1) }).strict()]);
/** Who a note on a request is for (VAN-3155). */
const AudienceWord = z.enum(['team', 'public']);
const PutBody = z.object({ why: z.string().max(2000).optional(), private: z.boolean().optional(), for: z.string().min(3).max(254).optional(), touches: z.record(z.string(), z.enum(MARKS)).optional(), kind: z.string().optional(), item: z.string().optional(), ref: z.string().min(1).max(200).optional(), title: z.string().optional(), labels: Labels.optional(), tags: z.array(z.string().min(1).max(40)).max(20).optional(), shares: z.record(z.string().min(1).max(200), z.number()).optional(), revision: z.string().min(1).max(200).optional(), body: z.string().max(200_000).optional(), edits: z.array(BodyEdit).min(1).max(50).optional(), parent: z.string().optional(), place: Place.optional(), plan: z.string().min(1).max(200).nullable().optional(), owner: z.string().min(1).max(200).nullable().optional(), scope: z.string().min(1).max(200).nullable().optional(), delegate: z.union([z.boolean(), z.string().min(1).max(200)]).optional(), start: z.union([z.literal(true), z.literal('anyway'), z.literal('now'), z.literal('after')]).optional(), words: z.string().min(1).max(2_000).optional(), workout: z.literal(true).optional(), waits: z.array(z.string().min(1).max(200)).min(1).max(50).optional(), about: z.array(z.string().min(3).max(500)).min(1).max(20).optional() }).strict();
// work makes the ask a Start card (VAN-3201): the work the item waits on, filed and started only on its person's press.
const StartWork = z.object({ title: z.string().max(400).optional(), done: z.array(z.string().max(400)).max(20).optional(), template: z.string().max(64).optional() }).strict();
// ask is a question for a person on the item, in any state; it moves nothing (VAN-3137).
// accept answers a proposal: every change, or the ones named, land with the move to its accepted state.
// on is the day the work was done, attested on a report-done move (VAN-3038).
const MoveBody = z.object({ to: z.string().optional(), labels: Labels.optional(), owner: z.string().min(1).max(200).nullable().optional(), scope: z.string().min(1).max(200).nullable().optional(), note: z.string().optional(), audience: AudienceWord.optional(), revision: z.string().optional(), on: z.string().max(10).optional(), ask: z.string().optional(), header: z.string().max(200).optional(), why: z.string().max(1000).optional(), choices: z.array(z.object({ label: z.string().max(400), line: z.string().max(1000), pick: z.boolean().optional(), because: z.string().max(1000).optional() }).strict()).max(20).optional(), multi: z.boolean().optional(), words: z.boolean().optional(), fields: QuestionFieldsSchema.optional(), send: z.string().max(200).optional(), asks: z.enum(ASKS).optional(), work: StartWork.optional(), reword: z.union([z.literal(true), z.string().min(1).max(64)]).optional(), explain: z.union([z.boolean(), z.string().min(1).max(200)]).optional(), options: z.array(z.string().max(200)).max(20).optional(), accept: z.union([z.literal(true), z.array(z.string().min(1).max(40)).min(1).max(50)]).optional() }).strict();
// A claim is a hold that runs out; renew keeps one; a watch is a hold that hears about the item and does none of the work.
const HandOutBody = z.object({ name: z.string().max(80, tooLongError('name', `a handout's name is at most 80 characters`)).optional(), words: z.string().max(2000, tooLongError('handout', `a handout's words are at most 2000 characters`)), items: z.array(z.string()).max(50).optional(), query: z.string().max(2000, tooLongError('query', `a handout's query is at most 2000 characters`)).optional(), by: z.string().optional(), from: z.string().max(200).optional() }).strict();
const HoldBody = z.object({ person: z.string().optional(), claim: z.union([z.literal(true), z.number().int().min(1).max(240)]).optional(), estimate: z.number().int().min(1).max(10080).optional(), began: z.string().min(1).max(40).optional(), renew: z.literal(true).optional(), watch: z.literal(true).optional(), snooze: z.string().min(1).max(40).optional(), handout: HandOutBody.optional() }).strict();
const Run = z.object({ summary: z.string(), proof: z.array(z.string()).optional(), handoff: z.string().optional(), seconds: z.number().nonnegative().optional(), ended: z.string().min(1).max(40).optional(), cost: z.object({ amount: z.number(), currency: z.string().min(1).max(10), tokens: z.number().int().nonnegative().optional() }).strict().optional() }).strict();
// Finishing a run is a release that carries the run record, and the move it ends with.
const ReleaseBody = z.object({ person: z.string().optional(), run: Run.optional(), move: z.string().optional(), watch: z.literal(true).optional(), snooze: z.literal(true).optional() }).strict();
const NoteBody = z.object({ text: z.string(), from: z.string().max(2000).optional(), to: z.string().max(120).optional(), audience: AudienceWord.optional(), files: z.array(z.string().min(1).max(64)).max(50).optional() }).strict();
const NoteEditBody = z.object({ text: z.string().optional(), audience: AudienceWord.optional() }).strict();
const NoteRetractBody = z.object({ reason: z.string().optional() }).strict();
const SuggestBody = z.object({ move: z.string(), values: z.record(z.string(), z.string()).optional(), why: z.record(z.string(), z.string()).optional(), duplicate: z.string().optional(), unsure: z.string().optional(), set: z.object({ need: z.string().optional(), work: z.string().optional(), new: z.object({ title: z.string(), kind: z.string() }).strict().optional(), with: z.string().optional() }).strict().optional() }).strict();
const AlignBody = z.object({ verdict: z.string(), brief: z.string(), line: z.object({ record: z.string(), quote: z.string() }).strict().optional() }).strict();
const AnswerBody = z.object({ start: StartWork.optional(), option: z.string().max(200).optional(), options: z.array(z.string().max(200)).min(1).max(8).optional(), text: z.string().optional(), question: z.string().max(64).optional(), values: z.record(z.string().max(40), z.string().max(2_000)).optional(), pictures: z.array(Picture).max(PICTURES_PER_ANSWER).optional() }).strict();
const SecretBody = z.object({ question: z.string().min(1).max(64), value: z.string().min(1).max(SECRET_MAX) }).strict();
const WithdrawBody = z.object({ note: z.string(), question: z.string().max(200).optional(), done: z.boolean().optional() }).strict();
const RunActBody = z.object({ act: z.enum(RUN_ACTS), text: z.string().optional() }).strict();
const MeasureBody = z.object({ value: z.number(), note: z.string().optional() }).strict();
const AttestBody = z.object({ points: z.number(), note: z.string() }).strict();
const ConfidenceBody = z.object({ level: z.enum(CONFIDENCES), note: z.string().optional() }).strict();
const CheckpointBody = z.object({ id: z.string().min(1).max(40), round: z.string().max(10).optional(), fields: z.record(z.string(), z.string()).optional(), sent: z.literal(true).optional() }).strict();
const DiscardBody = z.object({ note: z.string(), to: z.string().optional(), dryRun: z.boolean().optional() }).strict();
const RestoreBody = z.object({ note: z.string().optional() }).strict();
const MergeBody = z.object({ into: z.string().min(1), note: z.string().optional() }).strict();
const DetachBody = z.object({ note: z.string().min(1) }).strict();
const ShowcaseBody = z.object({ file: z.string().min(1).max(200).optional(), sentence: z.string().optional(), none: z.string().optional(), remove: z.literal(true).optional(), ask: z.string().optional(), unask: z.literal(true).optional() }).strict();
const HoldsBody = z.object({ note: z.string().optional(), change: z.string().min(1).max(300).optional(), version: z.string().min(1).max(100).optional() }).strict();
const TickBody = z.object({ criterion: z.union([z.number().int().min(1), z.string().min(1).max(1000)]), commit: z.string().optional(), check: z.string().optional(), note: z.string().optional(), picture: z.string().min(1).max(300).optional(), open: z.boolean().optional() }).strict();
const LinkBody = z.object({ rel: z.string(), target: z.string(), remove: z.boolean().optional(), share: z.number().min(0).max(100).optional(), why: z.string().max(200).optional() }).strict();
const AppBody = z.object({ clientId: z.string().min(1).max(200), name: z.string().min(1).max(200), workspace: z.string(), kinds: z.array(z.string()).max(50) }).strict();
const KindBody = z.object({ yaml: z.string().max(500_000), workspace: z.string().optional() }).strict();
const AbortBody = z.object({ note: z.string().min(1).max(4000) }).strict();
const EraseBody = z.object({ reason: z.string().min(1).max(500) }).strict();
const BatchBody = z.object({
  actions: z
    .array(
      z.discriminatedUnion('verb', [
        PutBody.extend({ verb: z.literal('put'), key: z.string().min(1).max(200) }),
        MoveBody.extend({ verb: z.literal('move'), item: z.string(), key: z.string().min(1).max(200) }),
        HoldBody.extend({ verb: z.literal('hold'), item: z.string(), key: z.string().min(1).max(200) }),
        ReleaseBody.extend({ verb: z.literal('release'), item: z.string(), key: z.string().min(1).max(200) }),
        AbortBody.extend({ verb: z.literal('abort'), item: z.string(), key: z.string().min(1).max(200) }),
        NoteBody.extend({ verb: z.literal('note'), item: z.string(), key: z.string().min(1).max(200) }),
        LinkBody.extend({ verb: z.literal('link'), item: z.string(), key: z.string().min(1).max(200) }),
        MeasureBody.extend({ verb: z.literal('measure'), item: z.string(), key: z.string().min(1).max(200) }),
        AttestBody.extend({ verb: z.literal('attest'), item: z.string(), key: z.string().min(1).max(200) }),
        DiscardBody.extend({ verb: z.literal('discard'), item: z.string(), key: z.string().min(1).max(200) }),
        RestoreBody.extend({ verb: z.literal('restore'), item: z.string(), key: z.string().min(1).max(200) }),
        HoldsBody.extend({ verb: z.literal('holds'), item: z.string(), key: z.string().min(1).max(200) }),
        TickBody.extend({ verb: z.literal('tick'), item: z.string(), key: z.string().min(1).max(200) }),
        z.object({ verb: z.literal('stamp'), item: z.string(), key: z.string().min(1).max(200), start: z.string().optional(), end: z.string().optional(), title: z.string().optional() }).strict(),
        z.object({ verb: z.literal('starter'), item: z.string(), key: z.string().min(1).max(200), on: z.boolean() }).strict(),
      ]),
    )
    .min(1)
    .max(100),
});

/** A note's id in a path: the number #notes shows. */
function noteId(c: Context<HubEnv>): number {
  const n = Number(c.req.param('note'));
  if (!Number.isSafeInteger(n) || n < 1) throw badRequest('a note is named by the id #notes shows, a whole number');
  return n;
}

/** The key that makes a write safe to send twice; every write carries one. */
export function idempotencyKey(c: Context<HubEnv>): string {
  const k = c.req.header('idempotency-key')?.trim();
  if (!k) throw badRequest('every write to an item carries an Idempotency-Key header, so a write sent twice lands once');
  if (k.length > 200) throw badRequest('an Idempotency-Key is at most 200 characters');
  return k;
}

type Ctx = AppContext;
type P = ReturnType<typeof principal>;

/** move, or its ask form. */
function moveVerb(ctx: Ctx, p: P, ref: string, b: z.infer<typeof MoveBody>, key: string): Promise<WriteAnswer> {
  if ((b.labels !== undefined || b.owner !== undefined || b.scope !== undefined) && (b.ask !== undefined || b.to === undefined)) throw badRequest('labels, owner, and scope go with to: the values saved with a move');
  if (b.ask !== undefined) {
    if (b.to !== undefined || b.revision !== undefined || b.on !== undefined) throw badRequest('ask moves nothing: the question is open on the item where it stands; leave out to, revision, and on');
    if (b.options !== undefined) throw badRequest(`a question's choices each have a label and a line: send choices, not options. ${ASK_SHAPE}`);
    return ask(ctx, p, ref, b.ask, key, { header: b.header, why: b.why, choices: b.choices, multi: b.multi, words: b.words, fields: b.fields, send: b.send, asks: b.asks, reword: b.reword, explain: b.explain, work: b.work });
  }
  if (b.options !== undefined || b.header !== undefined || b.why !== undefined || b.choices !== undefined || b.multi !== undefined || b.words !== undefined || b.reword !== undefined || b.explain !== undefined || b.work !== undefined) throw badRequest('header, why, choices, multi, words, reword, explain, and work go with ask: the shape of a question');
  if (!b.to && b.accept === undefined) throw badRequest('a move names the state to go to (to), asks a person a question (ask), or accepts a proposal (accept)');
  return move(ctx, p, ref, { to: b.to ?? '', note: b.note, audience: b.audience, revision: b.revision, on: b.on, accept: b.accept, labels: b.labels, owner: b.owner, scope: b.scope }, key);
}

/** hold, or its claim and renew forms. */
function holdVerb(ctx: Ctx, p: P, ref: string, b: z.infer<typeof HoldBody>, key: string): Promise<WriteAnswer> {
  if (b.claim !== undefined && b.renew) throw badRequest('claim takes the item; renew keeps a claim you hold; send one');
  if ((b.claim !== undefined || b.renew) && b.person !== undefined && b.person !== 'me') throw badRequest('a claim is always your own; leave out person');
  if (b.watch && (b.claim !== undefined || b.renew || (b.person !== undefined && b.person !== 'me'))) throw badRequest('a watch is your own and takes nothing else; send watch: true alone');
  if (b.snooze !== undefined) {
    if (b.watch || b.claim !== undefined || b.renew || b.person !== undefined) throw badRequest('a snooze is your own and takes nothing else; send snooze alone');
    return snooze(ctx, p, ref, b.snooze);
  }
  if (b.watch) return watch(ctx, p, ref, true, key);
  if (b.renew) return renew(ctx, p, ref, key);
  if (b.handout && b.claim === undefined) throw badRequest("handout goes with a claim: what the run was handed, sent with its first claim");
  if (b.estimate !== undefined && b.claim === undefined) throw badRequest('estimate goes with a claim: the minutes of agent work you told your person this sitting would take, without its waits');
  if (b.began !== undefined && b.claim === undefined) throw badRequest('began goes with a claim: when the work started, for work done before it had an item');
  if (b.claim !== undefined) return claim(ctx, p, ref, typeof b.claim === 'number' ? b.claim : undefined, key, b.handout, b.estimate, b.began);
  return hold(ctx, p, ref, b.person, key);
}

/** release, or its finish form: the run record, its move, and letting go. */
function releaseVerb(ctx: Ctx, p: P, ref: string, b: z.infer<typeof ReleaseBody>, key: string): Promise<WriteAnswer> {
  if (b.snooze) {
    if (b.watch || b.run || b.move !== undefined || b.person !== undefined) throw badRequest('unsnoozing is your own and takes nothing else; send snooze: true alone');
    return unsnooze(ctx, p, ref);
  }
  if (b.watch) {
    if (b.run || b.move !== undefined || (b.person !== undefined && b.person !== 'me')) throw badRequest('stopping a watch is your own and takes nothing else; send watch: true alone');
    return watch(ctx, p, ref, false, key);
  }
  if (!b.run) {
    if (b.move !== undefined) throw badRequest('a release moves the item only as it finishes a run; send run with move, or move the item first');
    return release(ctx, p, ref, b.person, key);
  }
  if (b.person !== undefined && b.person !== 'me') throw badRequest('a run is finished by the one who ran it; leave out person');
  const r = b.run;
  return finish(ctx, p, ref, { move: b.move, ended: r.ended, run: { summary: r.summary, proof: r.proof ?? [], ...(r.handoff !== undefined ? { handoff: r.handoff } : {}), ...(r.seconds !== undefined ? { seconds: r.seconds } : {}), ...(r.cost ? { cost: { amount: r.cost.amount, currency: r.cost.currency, ...(r.cost.tokens !== undefined ? { tokens: r.cost.tokens } : {}) } } : {}) } }, key);
}

/** `fields=title,state` as a list, or undefined for every field. */
const fieldsOf = (raw: string | undefined): string[] | undefined => (raw ? raw.split(',').map((f) => f.trim()).filter(Boolean) : undefined);

/** `held=VAN-1@5,VAN-2@7`: the version of each item the caller already holds. */
function heldOf(raw: string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pair of (raw ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const at = pair.lastIndexOf('@');
    const n = Number(pair.slice(at + 1));
    if (at < 1 || !Number.isInteger(n) || n < 0) throw badRequest('held is key@version pairs: held=VAN-1@5,VAN-2@7');
    out[pair.slice(0, at)] = n;
  }
  return out;
}

const answer = (c: Context<HubEnv>, a: WriteAnswer, created = false) => c.json({ status: a.status, key: a.key, line: a.line, ...(a.file ? { file: a.file } : {}), ...(a.left ? { left: a.left } : {}) }, created && a.status === 'done' ? 201 : 200);
const intParam = (raw: string | undefined, name: string): number | undefined => {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw badRequest(`${name} is a whole number`);
  return n;
};

export function itemRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const item = (c: Context<HubEnv>): string => decodeURIComponent(c.req.param('item') ?? '');

  reg.add({ method: 'get', path: '/kinds', summary: 'describe: the kinds of item the caller may see, each with its address, the name a write files in it by', tag: 'items', auth: 'user' });
  app.get('/kinds', async (c) => c.json({ kinds: (await kindsFor(ctx, principal(c))).map((k) => ({ address: k.address, ...k.definition })) }));

  reg.add({ method: 'get', path: '/kinds/:kind', summary: "describe: a kind's states, moves, labels, and roles, with a live count of items in each state", tag: 'items', params: ['kind'], auth: 'viewer' });
  app.get('/kinds/:kind', async (c) => {
    const { kind, counts } = await describeKind(ctx, principal(c), c.req.param('kind'));
    return c.json({ kind: { address: kind.address, ...kind.definition }, counts });
  });

  reg.add({ method: 'get', path: '/kinds/:kind/roadmap', summary: "A roadmap view's items as the reader may see them (VAN-3036): lanes, each item's parts, waits, proof age, dates and their source, forecast, and the milestone's critical chain; toward names a milestone; query narrows it by the item query (VAN-3042), a saved one as saved:<slug>; lanes, level, and past as on GET /roadmap", tag: 'items', params: ['kind'], query: ['toward', 'state', 'owner', 'holder', 'scope', 'label', 'due', 'query', 'fact', 'lanes', 'level', 'past'], auth: 'viewer' });
  app.get('/kinds/:kind/roadmap', async (c) => {
    const q = c.req.query();
    const label = q['label'] && /^[a-z][a-z0-9_]*:.+$/.test(q['label']) ? q['label'] : undefined;
    const due = q['due'] && (DUE_FILTERS as readonly string[]).includes(q['due']) ? (q['due'] as DueFilter) : undefined;
    const fact = q['fact'] ? factNamed(q['fact']) : undefined;
    return c.json(await roadmapOf(ctx, principal(c), c.req.param('kind'), { ...opt(q['query'], 'query'), ...opt(q['toward'], 'toward'), ...opt(q['level'], 'level'), ...opt(q['past'], 'past'), ...opt(q['lanes'], 'lanes'), ...opt(q['state'], 'state'), ...opt(q['owner'], 'owner'), ...opt(q['holder'], 'holder'), ...opt(q['scope'], 'scope'), ...(label ? { labels: { [label.slice(0, label.indexOf(':'))]: label.slice(label.indexOf(':') + 1) } } : {}), ...(due ? { due } : {}), ...(fact ? { fact } : {}) }));
  });

  reg.add({ method: 'get', path: '/items/:item/moves', summary: 'describe: the moves open to the caller on one item now, what each needs, the fields its form shows, and what it sets; to: one of them, with the inputs its form asks for, filled in with what the item holds (ask); for work a builder takes, start: what starting it now would do, each warning with its fixes, and the two hard limits (VAN-3211)', tag: 'items', params: ['item'], query: ['to'], auth: 'viewer' });
  app.get('/items/:item/moves', async (c) => c.json(await movesAnswer(ctx, principal(c), item(c), c.req.query('to'))));

  reg.add({ method: 'put', path: '/items', summary: "put: make an item, or change the fields named; by the caller's own key (kind + ref) it is safe to send twice", tag: 'items', body: { kind: "a kind's address (shop/bugs), for a new item or one named by ref; with item, another kind of its space, which it becomes with its key kept (VAN-3144); on an open request, the slug of the space it belongs in, which sends it on there (VAN-3155)", why: 'optional, with another kind of another space: why it goes; everyone who follows a request sent on reads it', item: 'optional: an item to change', ref: "optional: the owner's own key", title: 'optional', labels: 'optional: {name: value}; null removes one', tags: "optional: [word, ...], the item's whole set of tags (VAN-3219), each from its space's list; [] takes them all off", shares: "optional, an item with parts: {scope: percent}, the share of it each team is meant to do, the whole set, at most 100 together (VAN-3050); a plan, which moves nothing; {} takes them all off", revision: 'optional: the content revision', body: 'optional: Markdown, for a new item of a kind the hub keeps', edits: "optional: [{old, new}], each old matching the body exactly once; how a body changes", touches: "optional: {KEY: holds | reshape}, with a new body: a mark for each approved part under it that the change would make stale and the caller writes; holds when it still holds, reshape to send it back to be shaped; a new body that leaves one unmarked is refused with the items (VAN-3111)", parent: 'optional: an item key', place: "optional: first, last, {before: KEY}, or {after: KEY}; its order among its kind in its horizon, which its plan sets (VAN-3211), or with plan, in that plan", plan: 'optional: the plan it is in, by key or name (VAN-3211), last in it unless place says where; null takes it out, to the backlog. A running plan takes work only from its owner', for: "optional, on a new request: the email of the person it is filed for, by a member of the space's team; they are its first asker (VAN-3155)", owner: 'optional: who answers for it, me, an email, or team:<slug>; a new item with none takes its scope\'s steward', scope: "optional: the scope it serves, from the scope tree; a new item with none serves its space's", delegate: "optional, the owner's: true hands it to the owner's agents, an agent's id or name to that agent, false takes it back", waits: 'optional, a new item only: [KEY, ...], the items it waits on in order, linked in the same act that makes it; the item and its waits land whole or not at all', about: 'optional, a new item only: [catalog:<kind>:<key>, ...], the things of the catalog it is about, linked in the same act that makes it (guide#one-thing-in-the-catalog)', start: "optional, with item: true starts it (VAN-3211): it gets a go that keeps who started it, when, and what they said, first in line in its running plan; a start with a warning open (it waits on work outside its plan, a builder is on another part of its parent, its plan is over) answers 409 with each warning and its fixes; anyway starts past them, a person's or an agent's in its person's conversation; now starts it past all it waits on, work a builder is on too. Only the builder and spend limits hold it, and it starts when they let go", words: 'optional, with start: what the person said as they started it, kept on its go' }, auth: 'author', responses: { '201': 'created', '200': 'changed, unchanged, or a repeat' } });
  app.put('/items', async (c) => answer(c, await putOrStart(ctx, principal(c), await body(c, PutBody), idempotencyKey(c)), true));

  reg.add({ method: 'put', path: '/items/roadmap', summary: 'put many: a Markdown roadmap (a table with an epic column, or bullets under Now, Next, and Later) as items of a kind, sent as the request body; sent twice it makes nothing twice', tag: 'items', query: ['kind', 'dryRun'], auth: 'author' });
  app.put('/items/roadmap', async (c) => {
    const kind = c.req.query('kind');
    if (!kind) throw badRequest('name the kind: ?kind=PLAN');
    return c.json({ lines: await importRoadmap(ctx, principal(c), kind, await c.req.text(), c.req.query('dryRun') === 'true') });
  });

  reg.add({ method: 'put', path: '/items/import', summary: "put many: an import (VAN-3027). reader markdown takes a roadmap as text; a tracker reader's tickets come in batches, placed by the mapping file, items first and then their links. Matched by ref, sent twice it makes nothing twice; dryRun answers the same counts and writes nothing", tag: 'items', body: { kind: 'the kind a ticket goes to when the mapping picks no other', reader: 'markdown, youtrack, github, or jira', text: 'for markdown: the roadmap', from: 'where the tickets came from', mapping: 'the mapping file as YAML', tickets: 'a batch of tickets in the ticket shape', known: 'every ticket key the whole import brings', phase: 'items or links', dryRun: 'true answers and writes nothing' }, auth: 'author' });
  app.put('/items/import', async (c) => c.json(await runImport(ctx, principal(c), await body(c, ImportBody))));

  reg.add({ method: 'post', path: '/items/:item/move', summary: 'move: change state through the lifecycle; a refusal (409) names the moves open. ask: a question for a person, on any item in any state; it moves nothing, and the item waits on the person it asks until they answer (VAN-3137)', tag: 'items', params: ['item'], body: { to: 'a state id', labels: 'optional: {name: value}, saved with the move in one act, so it meets what the move needs; null removes one', owner: 'optional, with to: me, an email, or team:<slug>; null leaves it with nobody', scope: 'optional, with to: a scope id; null removes it', note: 'optional; some moves need one', revision: 'optional; some moves pin one', on: 'optional, YYYY-MM-DD, on a report-done move only: the day the work was done, attested and never proof', ask: 'optional, in place of to: a question for a person', header: 'with ask: the ask in a few words, at most 40 characters', why: 'with ask: one line, what the answer unblocks now', choices: 'with ask: 2 to 8 [{label, line, pick?, because?}]; each line says what the choice does and costs; exactly one pick, whose because says why (VAN-3142, VAN-3147)', multi: 'optional, with choices: true lets the person pick several', words: 'with ask, in place of choices: true when the answer is a fact only the person holds', reword: 'optional, with ask: true for the newest open question your side asked, or its id; it takes the new words and shape, and keeps whom it asks and the run that waits on it', explain: 'optional, with ask: true makes the words the explanation of the newest open question your side asked, shown on its card; the question stays open (VAN-0014)', work: "with ask and why, in place of header and choices: {title, done, template?}, a Start card for work the item cannot go on without, which another job owes; it files nothing until its person presses Start (VAN-3201)", accept: "for a proposal: true for every change, or the change ids; to may be left out" }, auth: 'viewer', responses: { '409': 'the lifecycle refuses it; details.open lists the moves open' } });
  app.post('/items/:item/move', async (c) => answer(c, await moveVerb(ctx, principal(c), item(c), await body(c, MoveBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/:item/hold', summary: 'hold: who has it now; person is me or an email. claim: hold it for a while (true: 20 minutes, or minutes), offered again when it runs out; renew: keep your claim; watch: hear what the people it names hear, without holding it; snooze: take it off your own Inbox and lists until a choice of its space (Later today, Tomorrow, Next week) or a day YYYY-MM-DD, VAN-3141; handout, with a claim: what the run was handed; estimate, with a claim: the minutes it was said to take, scored in #sizes; began, with a claim: when the work started, for work done before it had an item (VAN-3169)', tag: 'items', params: ['item'], body: { person: 'optional: me or an email', claim: 'optional: true or minutes', estimate: 'optional, with claim: the agent work in minutes, without waits, the caller said this sitting would take (VAN-3124)', began: "optional, with an agent's claim: when the work started: turn, session, or an instant no earlier than the session's start (VAN-3169)", renew: 'optional: true', watch: 'optional: true', snooze: 'optional: a choice of its space, or a day YYYY-MM-DD', handout: "optional, with claim: what the caller's run was handed (VAN-3074): { name?, words, items?, query?, by?: me or an email, from?: the run that handed it out }" }, auth: 'viewer' });
  app.post('/items/:item/hold', async (c) => answer(c, await holdVerb(ctx, principal(c), item(c), await body(c, HoldBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/:item/release', summary: 'release: let go of an item. run: finish a run as you let go, with its record and the move it ends with. watch: stop watching it. snooze: bring it back to your Inbox now', tag: 'items', params: ['item'], body: { person: 'optional: me or an email', run: "optional: {summary, proof, handoff, seconds, ended, cost}; ended, for work claimed with began: when the work was over: turn, or an instant after it began (VAN-3169)", move: 'optional, with run: the state to end in', watch: 'optional: true', snooze: 'optional: true' }, auth: 'viewer' });
  app.post('/items/:item/release', async (c) => answer(c, await releaseVerb(ctx, principal(c), item(c), await body(c, ReleaseBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/abort', summary: "abort: stop the agent run that holds the item, with why (VAN-3064). While a run's claim is live, no other run writes to it and no person moves it; a note, a watch, and an answer to the run still land. The person the claim is for, or an author of the item, aborts it. It ends the claim, puts a stop for the run on the broker, and stays in the item's history. An abort of a running sprint is its Stop: every open item of it pauses in its order and each run on one is aborted; a start of the sprint starts it again", tag: 'items', params: ['item'], body: { note: 'why' }, auth: 'user' });
  app.post('/items/:item/abort', async (c) => answer(c, await abort(ctx, principal(c), item(c), (await body(c, AbortBody)).note, idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/:item/notes', summary: 'note: a note on the item; a longer text is a file. from: the link to where it came from; the item shows the newest note from each place', tag: 'items', params: ['item'], body: { text: 'the note', audience: 'optional, on a request: public for a reply its asker reads, team for a note its team alone reads, as it is when left out', files: "optional: the ids of the item's files the note speaks of; whoever reads the note reads them", from: 'optional: an http or https link to where it came from', to: 'optional: run, to the run working the item (or its next round when none works it), or a run by its id; the broker carries it to the runtime' }, auth: 'author' });
  app.post('/items/:item/notes', async (c) => {
    const b = await body(c, NoteBody);
    return answer(c, await note(ctx, principal(c), item(c), b.text, idempotencyKey(c), b));
  });

  reg.add({ method: 'patch', path: '/items/:item/notes/:note', summary: "edit a note's words, or on a request who it is for (audience team or public, VAN-3155): its author, the item's owner, the owner of its kind's space, or a Platform admin. note is the id #notes shows. The history keeps what it said before", tag: 'items', params: ['item', 'note'], body: { text: 'optional: the new words', audience: 'optional: team or public' }, auth: 'viewer', responses: { '403': 'not the note\'s author, the item\'s owner, or a space owner', '404': 'no such note', '409': 'the note is retracted' } });
  app.patch('/items/:item/notes/:note', async (c) => answer(c, await editNote(ctx, principal(c), item(c), { id: noteId(c), ...(await body(c, NoteEditBody)) }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/notes/:note/retract', summary: 'retract a note, by the people who may edit it: it leaves #notes, the item page, and every count, and its history line stays. reason says why', tag: 'items', params: ['item', 'note'], body: { reason: 'optional: why it goes' }, auth: 'viewer', responses: { '403': 'not the note\'s author, the item\'s owner, or a space owner', '404': 'no such note' } });
  app.post('/items/:item/notes/:note/retract', async (c) => answer(c, await retractNote(ctx, principal(c), item(c), { id: noteId(c), reason: (await body(c, NoteRetractBody)).reason }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/suggest', summary: 'propose the values a move needs, each with one line of why, and an item it may repeat (VANR-391); it changes nothing on the item and stands until the item moves, and a card that asks for the move\'s needs shows it filled in', tag: 'items', params: ['item'], body: { move: 'the move, by its label or the state it reaches', values: 'optional: a value for each need, by name: owner (an email), scope, label:<name>, link:<rel>', why: 'one line of why for each value, by the same names', duplicate: 'optional: an item in the space it looks like a repeat of', unsure: 'optional: what it would need to know to fill a need', set: 'optional: the requests it shares one need with, shown to the owner as one card. On the first: need, the need in one or two sentences, and the one piece of work that serves them, as work (an item by key) or new {title, kind}. On each other: with, the first one by key' }, auth: 'author', responses: { '400': 'a value its need does not take, or one with no why' } });
  app.post('/items/:item/suggest', async (c) => answer(c, await suggest(ctx, principal(c), item(c), await body(c, SuggestBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/align', summary: "align: write how the item weighs against what its program wrote down (VAN-3151), of the problem when an ask arrives and of the fix when its plan is shaped. verdict fits or against, a brief a person reads in two minutes, and for against the line it goes against: the accepted record and the line's own words, which the hub checks. It changes nothing on the item and stands until its title or body changes; an ask from outside the space's team is accepted, and its plan approved, only with one that fits (VAN-3148)", tag: 'items', params: ['item'], body: { verdict: 'fits or against', brief: 'what the weighing found, at most 1600 characters', line: 'optional, with against: {record, quote}' }, auth: 'author' });
  app.post('/items/:item/align', async (c) => answer(c, await align(ctx, principal(c), item(c), await body(c, AlignBody), idempotencyKey(c))));

  // The live run on an item (VAN-3065): a runtime reports it, and a person answers it and acts on how it ended.
  reg.add({ method: 'post', path: '/items/:item/runs', summary: "report: a runtime's run on the item as it goes, one event at a time, in one shape for every runtime (ORC-4007). started: runtime, agent, stage, lane, round, trigger. stepped: step, status (started, done, failed, skipped), links. ended: epic (done, failed, waiting, aborted, budget), retry (whether trying again can help), summary, commits, pulls, pipelines, tests, evidence [{line, proof}], files, report (the one of its files that is its summary page), seconds, cost. run names it, or the run header the session sends. Only an agent or a module reports", tag: 'items', params: ['item'], body: { event: 'started|stepped|ended', run: 'optional: the run id', runtime: 'started: the runtime, such as graft', agent: 'optional', stage: 'optional', lane: 'optional', round: 'optional: the next by default', trigger: 'optional: person, event, or clock', step: 'stepped: its name', status: 'stepped', links: 'optional', outcome: 'ended', retry: 'optional', summary: 'optional', commits: 'optional', pulls: 'optional', pipelines: 'optional', tests: 'optional: {passed, failed}', evidence: 'optional', files: 'optional: file ids on the item', report: 'optional: one of files, the run\'s summary page', seconds: 'optional', cost: 'optional: {amount, currency, tokens?}' }, auth: 'author' });
  app.post('/items/:item/runs', async (c) => answer(c, await reportRun(ctx, principal(c), item(c), await body(c, RunReportSchema), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/answer', summary: 'answer: a question open on the item, with a choice it offers (option; options for a question that takes several), words (text), pictures, or any of them together; it clears the question, moves nothing, and tells who asked and who holds it. A person answers; an agent asks. Start on a Start card files the work it names, makes the item wait on it, and starts it', tag: 'items', params: ['item'], body: { option: 'optional: a choice offered, by its label', options: 'optional: several choices, for a question that takes several', text: 'optional: words', question: 'optional: which open question, by id; else the newest that asks you', values: 'optional: {name: value} for a question that asks for values; sending them is the yes', pictures: 'optional: pictures the person pasted, up to 4, each as POST /me/comments/pictures answered it; they land on the item as files with the answer', start: 'optional, with option Start on a Start card: the work as the person changed it, {title, done, template}' }, auth: 'viewer' });
  app.post('/items/:item/answer', async (c) => answer(c, await answerCard(ctx, principal(c), item(c), await body(c, AnswerBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/secret', summary: "secret: the value a step of needs secret asks its person for (VAN-2044). The hub hands it once to the store it names, which keeps it for a short time and lets only the person whose agent asked read it, as themselves; the step ends with where it is, and nothing the hub keeps carries the value. A person types it; an agent never sends one", tag: 'items', params: ['item'], body: { question: 'the open step, by id', value: 'the secret' }, auth: 'viewer', responses: { '409': 'the hub names no store, the step is not open, or the hub does not hold the reader\'s id at the sign-in provider' } });
  app.post('/items/:item/secret', async (c) => answer(c, await storeSecret(ctx, principal(c), item(c), await body(c, SecretBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/steps/look', summary: "look: the hub looks at the item's open steps now (VAN-3188), for anyone who reads the item. A step whose check reads an address on this hub is read at once, as the person who asked for the step; a connector the steps name is queued to run. A look that passes answers the step, as the hub, with what it found. A step looked at in the last minute is left as it is, unless now is sent. A step's card calls it as it opens and when its person comes back to it", tag: 'items', params: ['item'], body: { now: 'optional: true looks again at a step looked at in the last minute, when its person asks' }, auth: 'viewer', responses: { '200': '{ found: what each step a look ended was found as, queued: connector runs it queued }' } });
  app.post('/items/:item/steps/look', async (c) => {
    const p = principal(c);
    const sent = await body(c, z.object({ now: z.boolean().optional() }));
    const f = await findReadable(ctx, p, item(c));
    requireNotStake(f, f.item.questions.some((q) => asks(q, p)));
    return c.json(await lookAtSteps(ctx, f, { when: sent.now === true ? 'asked' : 'opened', who: p.userId, now: sent.now === true }));
  });
  reg.add({ method: 'post', path: '/items/:item/withdraw', summary: "withdraw: the side that asked takes back an open question it no longer needs (VAN-3137), with a note that says why: the fact that settled it, or that it was asked in error. It answers nothing; it clears the question and tells the people it asked and the item's holder. The one who asked, an agent acting for the same person, or for a question the hub asked, the item's owner and their agents", tag: 'items', params: ['item'], body: { note: 'why it is withdrawn', question: 'optional: which open question, by id; else the newest your side asked' }, auth: 'viewer' });
  app.post('/items/:item/withdraw', async (c) => answer(c, await withdrawQuestion(ctx, principal(c), item(c), await body(c, WithdrawBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/runs/act', summary: "act on a run that ended asking for a person: retry it, refine it (text: what the next round should do differently, a note to it, then retry), or withdraw it. Each is an event on the broker for the runtime", tag: 'items', params: ['item'], body: { act: 'retry|refine|withdraw', text: 'with refine: what to do differently' }, auth: 'author' });
  app.post('/items/:item/runs/act', async (c) => {
    const b = await body(c, RunActBody);
    return answer(c, await actOnRun(ctx, principal(c), item(c), b.act, b.text, idempotencyKey(c)));
  });

  reg.add({ method: 'post', path: '/items/:item/measure', summary: "measure: a goal's value now, with a note that says why (VAN-3085); only a measure sets its current. A goal whose measure reads a source takes its value from there", tag: 'items', params: ['item'], body: { value: 'a number', note: 'optional: why it moved' }, auth: 'author' });
  app.post('/items/:item/measure', async (c) => answer(c, await measure(ctx, principal(c), item(c), await body(c, MeasureBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/:item/attest', summary: "attest: the goal's owner adds points of the way on top of what the record shows, with a note naming the work it covers (VAN-3105); a negative takes some back. Only the owner, by their own hand: an agent, a job, or an automation token is refused", tag: 'items', params: ['item'], body: { points: 'points of the way, -100 to 100', note: 'the work it covers' }, auth: 'author' });
  app.post('/items/:item/attest', async (c) => answer(c, await attest(ctx, principal(c), item(c), await body(c, AttestBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/confidence', summary: "confidence: the goal's owner says how sure they are of it, high, medium, or low (VAN-3161); medium and low say what is in the way. Only the owner, by their own hand: an agent, a job, or an automation token is refused", tag: 'items', params: ['item'], body: { level: 'high, medium, or low', note: 'why; needed below high' }, auth: 'author' });
  app.post('/items/:item/confidence', async (c) => answer(c, await setConfidence(ctx, principal(c), item(c), await body(c, ConfidenceBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/checkpoint', summary: "checkpoint: keep drafted fields of a round of a goal's checkpoint, or mark the round sent (VAN-3161). The goal's owner writes any drafted field and marks it sent, by their own hand; an agent they asked writes for them; a job drafts, and a draft never takes the place of the owner's words. Only the owner and their manager read it back", tag: 'items', params: ['item'], body: { id: "the checkpoint's id", round: 'its year, or the Monday of its week; this one when absent', fields: 'drafted fields by id, each with its words', sent: 'true: the owner sent it on' }, auth: 'author' });
  app.post('/items/:item/checkpoint', async (c) => {
    const b = await body(c, CheckpointBody);
    return answer(c, await keepCheckpoint(ctx, principal(c), item(c), { checkpoint: b.id, occurrence: b.round, fields: b.fields, sent: b.sent }, idempotencyKey(c)));
  });

  reg.add({ method: 'post', path: '/items/:item/discard', summary: "discard: an item made by mistake (VAN-3109), kept whole and read only, out of every list, search, query, count, queue, rollup, roadmap, goals page, and Room; a read of its key answers one line. Only a closed item, by its owner, its kind's space owner, or a Platform admin, never a background run; refused only while a live item links it part-of, waits-on, toward, or proof; a record or a document that cites it stays as written and reads as the pointer. to names the item that replaced it; dryRun says what it would hide, what blocks it, and what cites it", tag: 'items', params: ['item'], body: { note: 'why', to: 'optional: the item that replaced it', dryRun: 'optional: true changes nothing' }, auth: 'viewer', responses: { '409': 'open, or something still needs it' } });
  app.post('/items/:item/discard', async (c) => answer(c, await discard(ctx, principal(c), item(c), await body(c, DiscardBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/:item/restore', summary: 'restore: bring a discarded item back as it was (VAN-3109), by the people who may discard it', tag: 'items', params: ['item'], body: { note: 'optional: why' }, auth: 'viewer' });
  app.post('/items/:item/restore', async (c) => answer(c, await restore(ctx, principal(c), item(c), await body(c, RestoreBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/merge', summary: 'merge: the item is the same work as another, which it folds into: its notes and links move to the kept item, it closes as a duplicate of it, and an approved kept item asks its owner again (guide#working-with-items)', tag: 'items', params: ['item'], body: { into: 'the key of the item to keep', note: 'optional: why' }, auth: 'author' });
  app.post('/items/:item/merge', async (c) => answer(c, await reshape(ctx, principal(c), item(c), { do: 'merge', ...(await body(c, MergeBody)) }, idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/holds', summary: 'holds: a stale item still holds as approved (VAN-3111): what moved under it is judged at the version it has now, and the queue offers it again; 409 when nothing moved. To say it does not, move it back to be shaped with a note', tag: 'items', params: ['item'], body: { note: 'optional: why it still holds', change: 'optional: judge only the thing that moved by this name, as #footing names it', version: 'optional, with change: the version you read, as a recheck run\'s trigger names it; 409 when it moved again since' }, auth: 'viewer' });
  app.post('/items/:item/holds', async (c) => answer(c, await holds(ctx, principal(c), item(c), await body(c, HoldsBody), idempotencyKey(c))));
  reg.add({ method: 'post', path: '/items/:item/ticks', summary: "tick: a criterion of the item's Done when is met (VAN-0007), with one piece of evidence; open: true takes the tick back, with a note that says why. A criterion is a bullet under the body's ## Done when; a reworded one reads as open until it is ticked again", tag: 'items', params: ['item'], body: { criterion: 'its place in the list, from 1, or its words', commit: 'evidence: the SHA, or repository@sha, that met it', check: 'evidence: the check that showed it, a name or a link', note: 'evidence: how it was met; with open, why it is open again', picture: 'evidence: a picture attached to the item, by its name or id; a (picture) line takes only this', open: 'optional: true takes the tick back' }, auth: 'viewer' });
  app.post('/items/:item/ticks', async (c) => answer(c, await tick(ctx, principal(c), item(c), await body(c, TickBody), idempotencyKey(c))));

  reg.add({ method: 'get', path: '/items/:item/measure', summary: "A goal's measures and attestations, newest first: part measured with the value, or part attested with the points, when, who set it or the source it was read from, and why; before=<position> reads on", tag: 'items', params: ['item'], query: ['before', 'limit'], auth: 'viewer' });
  app.get('/items/:item/measure', async (c) => {
    const f = await findItem(ctx, principal(c), item(c));
    if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal`);
    const before = intParam(c.req.query('before'), 'before');
    const limit = intParam(c.req.query('limit'), 'limit');
    return c.json(await readingsOf(ctx.dbRead, f.item.id, { ...(before ? { before } : {}), ...(limit ? { limit } : {}) }));
  });

  reg.add({ method: 'get', path: '/workspaces/:workspace/goals', summary: "A space's goals for one year (VAN-3085), nested under their parents, each with its progress in two parts, attributed and attested (VAN-3105), its owner's review weight, measure, children and its owner's own work rolled up by share, and what works toward it. On a personal space, person is its owner's goals in every space, Department and Personal, with their review weights summed (VAN-3108); a manager reads a direct report's, read only", tag: 'items', params: ['workspace'], query: ['year'], auth: 'viewer' });
  app.get('/workspaces/:workspace/goals', async (c) => c.json(await goalsView(ctx, principal(c), c.req.param('workspace'), intParam(c.req.query('year'), 'year') ?? Number(dayOf().slice(0, 4)))));

  reg.add({ method: 'get', path: '/workspaces/:workspace/map', summary: "A space's map (VAN-3126): a lane per program, each counting its open work, with the items drawn as a roadmap draws them. mode mine (a personal space: what its person owns, holds, asked for, their agents work, and what waits on them), ours (a personal space: the plan of every program its person belongs to; a team or program space: all the work that serves it, every level, which its mine reads too), or everything (a personal space: the plan of every program its person may see; a team or program space: the plan under its scope). A plan draws the top epics, every level once open names a lane. days keeps finished work that long behind today (90). A person's map is their own", tag: 'items', params: ['workspace'], query: ['mode', 'open', 'days'], auth: 'viewer' });
  app.get('/workspaces/:workspace/map', async (c) => {
    const mode = c.req.query('mode') ?? 'mine';
    if (mode !== 'mine' && mode !== 'ours' && mode !== 'everything') throw badRequest('mode is mine, ours, or everything');
    const open = c.req.query('open');
    const days = intParam(c.req.query('days'), 'days');
    return c.json(await mapOf(ctx, principal(c), c.req.param('workspace'), { mode, ...(open ? { open } : {}), ...(days !== undefined ? { days } : {}) }));
  });

  reg.add({ method: 'post', path: '/items/:item/files', summary: 'attach: a file about the work, sent as the request body; the file is stored before the event. caption says what it shows, in a few words. A picture may say what it shows (VAN-3143): screen, when (before or after the change), and data (the test or demo data it was taken on)', tag: 'items', params: ['item'], query: ['name', 'caption', 'screen', 'when', 'data'], auth: 'author' });
  app.post('/items/:item/files', async (c) => {
    const name = c.req.query('name');
    if (!name) throw badRequest('name the file: ?name=proof.pdf');
    const screen = c.req.query('screen');
    const when = c.req.query('when');
    if (screen && when !== 'before' && when !== 'after') throw badRequest('a picture that names its screen says when it was taken: when=before or when=after');
    const shot = screen ? { screen, when: when as 'before' | 'after', data: c.req.query('data') } : undefined;
    const body = c.req.raw.body ?? new Uint8Array();
    return answer(c, await attach(ctx, principal(c), item(c), { name, contentType: c.req.header('content-type') ?? 'application/octet-stream', body, caption: c.req.query('caption'), shot }, idempotencyKey(c)));
  });

  reg.add({ method: 'post', path: '/items/:item/showcase', summary: "showcase: a done item's verdict on its one page for people who were not there (VAN-3143): file (an HTML file attached to the item, by name or id) with sentence (its first sentence), none (why it gets no page), ask (a person asks for a page of this item, done or not: who it is for, empty for nobody named), unask: true (the ask is taken back), or remove: true (a person takes its page away). A job never replaces a person's page; 409 when the item is not done and nobody asked", tag: 'items', params: ['item'], body: { file: 'the page: an HTML file on the item', sentence: "with file: the page's first sentence", none: 'why it gets no page', ask: 'who the page is for, empty for nobody named', unask: 'true: the ask is taken back', remove: 'true: a person takes its page away' }, auth: 'author' });
  app.post('/items/:item/showcase', async (c) => answer(c, await showcase(ctx, principal(c), item(c), await body(c, ShowcaseBody), idempotencyKey(c))));

  reg.add({ method: 'get', path: '/items/:item/files/:id', summary: 'A file on an item', tag: 'items', params: ['item', 'id'], auth: 'viewer' });
  app.get('/items/:item/files/:id', async (c) => {
    const row = await storedFile(ctx, await findReadable(ctx, principal(c), item(c)), c.req.param('id'));
    if (!row) throw new HttpError(404, 'no such file on this item');
    const file = await ctx.blob.getStream(row.blob_key);
    if (!file) throw new HttpError(404, 'the file is gone from the store');
    return new Response(file.body, { headers: { 'content-type': mediaType(row.content_type), 'content-length': String(file.size), 'content-disposition': `attachment; filename="${row.name.replace(/"/g, '')}"` } });
  });

  reg.add({ method: 'delete', path: '/items/:item/files/:id', summary: "detach: remove a file from the item, with why (note). Its bytes are deleted from storage; the history keeps who removed which file name, when, and why. A Done when tick it proved opens again, and a showcase it was the page of is taken away. The person who attached it, the item's owner, its kind's space owner, or a Platform admin, or their agent in a session they started", tag: 'items', params: ['item', 'id'], body: { note: 'why it goes' }, auth: 'author' });
  app.delete('/items/:item/files/:id', async (c) => answer(c, await detach(ctx, principal(c), item(c), { file: c.req.param('id'), ...(await body(c, DetachBody)) }, idempotencyKey(c))));

  reg.add({ method: 'get', path: '/items/:item/files/:id/view', summary: 'A file on an item, opened in place (VAN-3113): a picture, a PDF, an HTML page, or text up to 1 MB. All but a PDF are served under the bundle policy, so nothing in them runs and they reach nothing', tag: 'items', params: ['item', 'id'], auth: 'viewer', responses: { '415': 'a file a browser cannot show; it downloads' } });
  app.get('/items/:item/files/:id/view', async (c) => {
    const f = await findReadable(ctx, principal(c), item(c));
    const row = await storedFile(ctx, f, c.req.param('id'));
    if (!row) throw new HttpError(404, 'no such file on this item');
    const stored = { ...row, contentType: mediaType(row.content_type) };
    const kind = previewOf(stored);
    if (!kind) throw new HttpError(415, `${row.name} does not open in place; it downloads at ${fileHref(f.item.key, c.req.param('id'))}`);
    const file = await ctx.blob.getStream(row.blob_key);
    if (!file) throw new HttpError(404, 'the file is gone from the store');
    // A browser's PDF reader does not open in a sandbox, so a PDF is held to frames of the hub alone. A file's bytes never change under its id.
    return new Response(file.body, { headers: { 'content-type': previewType(kind, stored), 'content-length': String(file.size), 'content-disposition': `inline; filename="${row.name.replace(/"/g, '')}"`, 'content-security-policy': kind === 'pdf' ? "frame-ancestors 'self'" : BUNDLE_POLICY, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400, immutable' } });
  });

  reg.add({ method: 'post', path: '/items/:item/links', summary: 'link: came-from, part-of, waits-on, relates to, or duplicates an item, toward a milestone or a goal, follows a goal of an earlier year, a box or a view (workspace/document#id), or a decision record; remove: true takes one away', tag: 'items', params: ['item'], body: { rel: 'came-from, part-of, waits-on, toward, relates, duplicates, follows, box, view, or decision', target: 'what it links to', remove: 'optional', share: 'optional: a goal linked part-of a goal, its share of that parent, 0 to 100 (VAN-3104)' }, auth: 'author' });
  app.post('/items/:item/links', async (c) => answer(c, await link(ctx, principal(c), item(c), await body(c, LinkBody), idempotencyKey(c))));

  reg.add({ method: 'post', path: '/items/batch', summary: 'Several writes in one request; each commits alone with its own key, and the answer says in a line each which landed', tag: 'items', body: { actions: '[{verb: put | move | hold | release | abort | note | link | measure | attest | discard | restore | holds | tick | stamp | starter, key, ...that verb\'s body, item}]; stamp: start or end (an anchor date) and title start a plan like the item; starter: on marks it a starter of its space' }, auth: 'user' });
  app.post('/items/batch', async (c) => {
    const p = principal(c);
    const { actions } = await body(c, BatchBody);
    const results: { status: string; key?: string; line: string; moved?: string }[] = [];
    for (const a of actions) {
      try {
        const { verb, key, ...rest } = a;
        const r = await (async (): Promise<WriteAnswer> => {
          switch (a.verb) {
            case 'put':
              return putOrStart(ctx, p, rest as z.infer<typeof PutBody>, key);
            case 'move': {
              const { item: ref, ...b } = rest as z.infer<typeof MoveBody> & { item: string };
              return moveVerb(ctx, p, ref, b, key);
            }
            case 'hold': {
              const { item: ref, ...b } = rest as z.infer<typeof HoldBody> & { item: string };
              return holdVerb(ctx, p, ref, b, key);
            }
            case 'release': {
              const { item: ref, ...b } = rest as z.infer<typeof ReleaseBody> & { item: string };
              return releaseVerb(ctx, p, ref, b, key);
            }
            case 'abort':
              return abort(ctx, p, a.item, a.note, key);
            case 'note':
              return note(ctx, p, a.item, a.text, key, a);
            case 'measure':
              return measure(ctx, p, a.item, { value: a.value, note: a.note }, key);
            case 'attest':
              return attest(ctx, p, a.item, { points: a.points, note: a.note }, key);
            case 'link':
              return link(ctx, p, a.item, { rel: a.rel, target: a.target, ...(a.remove ? { remove: true } : {}), ...(a.share !== undefined ? { share: a.share } : {}) }, key);
            case 'discard':
              return discard(ctx, p, a.item, { note: a.note, to: a.to, dryRun: a.dryRun }, key);
            case 'restore':
              return restore(ctx, p, a.item, { note: a.note }, key);
            case 'holds':
              return holds(ctx, p, a.item, { note: a.note, change: a.change, version: a.version }, key);
            case 'tick':
              return tick(ctx, p, a.item, a, key);
            case 'stamp':
              return stamp(ctx, p, a.item, { start: a.start, end: a.end, title: a.title }, key);
            case 'starter':
              return markStarter(ctx, p, a.item, a.on);
          }
        })();
        void verb;
        results.push({ status: r.status, key: r.key, line: r.line });
      } catch (err) {
        results.push({ status: 'refused', line: `${'item' in a ? a.item : (a.kind ?? 'put')}: ${err instanceof HttpError ? err.message : (err as Error).message}`, ...(err instanceof HttpError && err.details?.['moved'] ? { moved: err.message } : {}) });
      }
    }
    return c.json({ results });
  });

  reg.add({ method: 'get', path: '/items/:item', summary: "get: one item's card, and its body when the hub keeps it; fields=title,state,body answers only those; held=<version> answers an unchanged item with nothing", tag: 'items', params: ['item'], query: ['held', 'fields'], auth: 'viewer' });
  app.get('/items/:item', async (c) => {
    const p = principal(c);
    const f = await findReadable(ctx, p, item(c));
    const fields = fieldsOf(c.req.query('fields'));
    const held = intParam(c.req.query('held'), 'held');
    if (f.publicly) {
      const view = await publicView(ctx, p, f);
      if (held === view.version) return c.json({ item: view.key, unchanged: view.version });
      const { body: words, ...card } = view;
      return c.json({ card: pick(card, fields?.filter((x) => x !== 'body'), PUBLIC_FIELDS), ...(words && (!fields || fields.includes('body')) ? { body: words } : {}) });
    }
    if (held === f.item.position) return c.json({ item: f.item.key, unchanged: f.item.position });
    const card = await cardOf(ctx, p, f);
    const withBody = card.hasBody && (!fields || fields.includes('body'));
    return c.json({ card: pick(card, fields?.filter((x) => x !== 'body'), CARD_FIELDS), ...(withBody ? { body: await bodyOf(ctx, f.item) } : {}) });
  });

  reg.add({ method: 'get', path: '/items/:item/ended', summary: 'How a dropped item ended: its state, the day, the reason written on the move, and the work that took its place, which another hub reads for a request that waited on it; null while it is not dropped', tag: 'items', params: ['item'], auth: 'viewer' });
  app.get('/items/:item/ended', async (c) => c.json({ ended: await endedOf(ctx, principal(c), await findItem(ctx, principal(c), item(c))) }));

  reg.add({ method: 'get', path: '/items/:item/history', summary: "An item's events, newest first, a page at a time", tag: 'items', params: ['item'], query: ['before', 'limit'], auth: 'viewer' });
  app.get('/items/:item/history', async (c) => c.json(await history(ctx, await findReadable(ctx, principal(c), item(c)), { ...(intParam(c.req.query('before'), 'before') ? { before: intParam(c.req.query('before'), 'before')! } : {}), ...(intParam(c.req.query('limit'), 'limit') ? { limit: intParam(c.req.query('limit'), 'limit')! } : {}) })));

  reg.add({ method: 'get', path: '/items/:item/notes', summary: "An item's notes, newest first, a page at a time", tag: 'items', params: ['item'], query: ['before', 'limit'], auth: 'viewer' });
  app.get('/items/:item/notes', async (c) => c.json(await notes(ctx, await findReadable(ctx, principal(c), item(c)), { ...(intParam(c.req.query('before'), 'before') ? { before: intParam(c.req.query('before'), 'before')! } : {}), ...(intParam(c.req.query('limit'), 'limit') ? { limit: intParam(c.req.query('limit'), 'limit')! } : {}) })));

  reg.add({ method: 'get', path: '/items', summary: 'get many by key (keys=VAN-1,VAN-2, held=VAN-1@5), or find: a page of items the caller may see, filtered, with the total; owner=me|email|team:<slug>, scope=<id> (and the scopes under it), delegated=true|false, due=soon|overdue (a work item due date: within DUE_SOON_DAYS of today, or before today and not done or parked, in the hub time zone); fact=backlog|stale|quiet|blocked|orphan|unproven|freed (worked out, never stored: approved and not started, in no plan, with no go and no milestone; approved, and something its approval rests on moved since (VAN-3111); open with no activity for the stale_days of its kind (for an item a tracker brought, the last change in its tracker); open and waiting on an item or a ticket not closed; under way, nobody holds it, and a release carries every commit that names it, but nobody reported it done; done on a person\'s word, and the proof it names has not certified it yet; not started, nobody holds or claims it, not stale, and everything it waited on is done or parked (VAN-0007)); count=state|class|kind|holder answers counts; watcher=me|email (the items they watch), working=me|email (the items their agents work now, under a live claim), open=true (not done and not parked); list=queue answers what the caller may pick up (the items delegated to its agents, and those a role it holds waits on); list=mine answers the work of the caller across every space: owned, running (live runs of their agents), waiting (reviews, questions, and role moves that wait on them, each with why), watched, and due, each a page of rows with its total; list=asked answers every request they asked or joined, in every space, open first, each as its public view says it, with its latest public note and the question that waits on them, and the drafts they have not sent (page=2 for the next page); fields=title,state answers only those; query=<the item query> (VAN-3042, guide#queries) names the set in one text, alone or with fields, and answers a page of rows with the columns it asks for, the total, page, pages, and next: the query that reads the next page', tag: 'items', query: ['keys', 'held', 'kind', 'state', 'class', 'holder', 'asker', 'owner', 'watcher', 'working', 'open', 'scope', 'delegated', 'due', 'fact', 'parent', 'q', 'label.<name>', 'limit', 'offset', 'count', 'list', 'page', 'fields', 'query'], auth: 'user' });
  app.get('/items', async (c) => {
    const p = principal(c);
    const fields = fieldsOf(c.req.query('fields'));
    const text = c.req.query('query');
    if (text !== undefined) {
      const others = Object.keys(c.req.queries()).filter((k) => k !== 'query' && k !== 'fields');
      if (others.length) throw badRequest(`query names the whole set; put ${others.join(', ')} in its text (guide#queries)`);
      const r = await runQuery(ctx, p, text, { publicly: true });
      return c.json({ query: r.query, rows: r.rows.map((row) => (fields ? { ...pick(row, fields, ROW_FIELDS), ...(row.columns ? { columns: row.columns } : {}) } : row)), total: r.total, page: r.page, pages: r.pages, ...(r.next ? { next: r.next } : {}) });
    }
    const keys = c.req.query('keys');
    if (keys) return c.json({ items: (await get(ctx, p, keys.split(',').map((k) => k.trim()).filter(Boolean), heldOf(c.req.query('held')))).map((x) => ('card' in x ? { card: pick(x.card, fields, CARD_FIELDS) } : 'view' in x ? { card: pick(x.view, fields, PUBLIC_FIELDS) } : x)) });
    const list = c.req.query('list');
    if (list !== undefined && list !== 'queue' && list !== 'mine' && list !== 'asked') throw badRequest('list is queue (what you may pick up), mine (your own work across every space), or asked (every request you asked or joined, in every space)');
    if (list === 'asked') return c.json(await askedBy(ctx, p, intParam(c.req.query('page'), 'page')));
    if (list === 'mine') {
      const limit = intParam(c.req.query('limit'), 'limit');
      return c.json(await openWork(ctx, p, Math.min(limit ?? MINE_PAGE, 50)));
    }
    if (list === 'queue') {
      const kind = c.req.query('kind');
      const limit = intParam(c.req.query('limit'), 'limit');
      return c.json(await queue(ctx, p, { ...(kind ? { kinds: kind.split(',') } : {}), ...(limit ? { limit } : {}) }));
    }
    const cls = c.req.query('class');
    if (cls && !(STATE_CLASSES as readonly string[]).includes(cls)) throw badRequest(`class is one of ${STATE_CLASSES.join(', ')}`);
    const count = c.req.query('count');
    if (count && !['state', 'class', 'kind', 'holder'].includes(count)) throw badRequest('count is state, class, kind, or holder');
    const labels = Object.fromEntries(Object.entries(c.req.queries()).filter(([k]) => k.startsWith('label.')).map(([k, v]) => [k.slice(6), v[0] ?? '']));
    const delegated = c.req.query('delegated');
    if (delegated !== undefined && delegated !== 'true' && delegated !== 'false') throw badRequest('delegated is true or false');
    const due = c.req.query('due');
    if (due !== undefined && !(DUE_FILTERS as readonly string[]).includes(due)) throw badRequest(`due is ${DUE_FILTERS.join(' or ')}`);
    const word = c.req.query('fact');
    const fact = word === undefined ? undefined : factNamed(word);
    if (word !== undefined && !fact) throw badRequest(`fact is ${FACTS.join(', ')}`);
    const kind = c.req.query('kind');
    const r = await find(ctx, p, {
      publicly: true,
      ...(kind ? { kinds: kind.split(',') } : {}),
      ...opt(c.req.query('state'), 'state'),
      ...(cls ? { class: cls as (typeof STATE_CLASSES)[number] } : {}),
      ...opt(c.req.query('holder'), 'holder'),
      ...opt(c.req.query('asker'), 'asker'),
      ...opt(c.req.query('owner'), 'owner'),
      ...opt(c.req.query('watcher'), 'watcher'),
      ...opt(c.req.query('working'), 'working'),
      ...(c.req.query('open') === 'true' ? { open: true } : {}),
      ...opt(c.req.query('scope'), 'scope'),
      ...(delegated !== undefined ? { delegated: delegated === 'true' } : {}),
      ...(due !== undefined ? { due: due as DueFilter } : {}),
      ...(fact ? { fact } : {}),
      ...opt(c.req.query('parent'), 'parent'),
      ...opt(c.req.query('q'), 'q'),
      labels,
      ...opt(intParam(c.req.query('limit'), 'limit'), 'limit'),
      ...opt(intParam(c.req.query('offset'), 'offset'), 'offset'),
      ...(count ? { countBy: count as 'state' } : {}),
    });
    return c.json(fields ? { ...r, rows: r.rows.map((row) => pick(row, fields, ROW_FIELDS)) } : r);
  });

  reg.add({ method: 'get', path: '/documents/:id/plan', summary: "The plan on a document: the items the caller may see that add, change, or retire its boxes and views, with where each stands and its horizon", tag: 'items', params: ['id'], auth: 'viewer' });
  app.get('/documents/:id/plan', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'viewer');
    // A document that defines a kind draws its lifecycle; each state shows a live count of the items the reader may see in it.
    const kind = await maybe<{ address: string; name: string; definition: KindDef }>(ctx.db, 'select address, name, definition from item_kinds where document_id = $1', [document.id]);
    const lifecycle = kind && !kind.definition.drawnIn.shipped && !kind.definition.drawnIn.kind ? { view: kind.definition.drawnIn.view, kind: kind.address, name: kind.name, counts: (await find(ctx, p, { publicly: true, kinds: [kind.address], countBy: 'state' })).counts ?? {} } : undefined;
    return c.json({ items: await planOf(ctx, p, document.id), ...(lifecycle ? { lifecycle } : {}) });
  });

  reg.add({ method: 'post', path: '/apps', summary: "Register a module's OAuth client with the kinds it works and the space they live in; admins only", tag: 'items', body: { clientId: 'the client id the issuer signs for', name: 'name', workspace: 'space slug', kinds: '[prefixes]' }, auth: 'admin' });
  app.post('/apps', async (c) => c.json({ app: await registerApp(ctx, principal(c), await body(c, AppBody)) }));

  reg.add({ method: 'get', path: '/apps', summary: "Modules' apps and the kinds each works; admins only", tag: 'items', auth: 'admin' });
  app.get('/apps', async (c) => c.json({ apps: await listApps(ctx, principal(c)) }));

  reg.add({ method: 'put', path: '/kinds/:kind', summary: "Load a kind's file from a pipeline: the document with its kind block, made or changed. A module loads its own kinds into its own space", tag: 'items', params: ['kind'], body: { yaml: 'the kinds file', workspace: 'for a person: the space slug' }, auth: 'author' });
  app.put('/kinds/:kind', async (c) => {
    const b = await body(c, KindBody);
    return c.json(await loadKind(ctx, principal(c), c.req.param('kind'), b.yaml, b.workspace));
  });

  reg.add({ method: 'delete', path: '/items/:item', summary: "Erase what an item says, for good: a hard delete that is itself an event and keeps the history's order. Admins only", tag: 'items', params: ['item'], body: { reason: 'why' }, auth: 'admin' });
  app.delete('/items/:item', async (c) => answer(c, await erase(ctx, principal(c), item(c), (await body(c, EraseBody)).reason, idempotencyKey(c))));

  reg.add({ method: 'get', path: '/changes', summary: 'changes: everything that changed after a position, in order, on items the caller may see; carry on from next', tag: 'items', query: ['after', 'limit', 'kinds'], auth: 'user' });
  app.get('/changes', async (c) => {
    const kinds = c.req.query('kinds');
    return c.json(await changes(ctx, principal(c), { ...(intParam(c.req.query('after'), 'after') !== undefined ? { after: intParam(c.req.query('after'), 'after')! } : {}), ...(intParam(c.req.query('limit'), 'limit') ? { limit: intParam(c.req.query('limit'), 'limit')! } : {}), ...(kinds ? { kinds: kinds.split(',') } : {}) }));
  });

  return app;
}
