/**
 * A conversation opened from a card (VAN-5039): Ask on the Desk starts one
 * with what the card showed already in it, so the person asks "what is
 * this telling me?" without moving anything. The hub writes the card's
 * facts as an `about` event: the thing and its link, who is on the other
 * end, the question and the last note, and what each answer would cause.
 * Sprout reads it once, before its first turn. Opening it moves nothing
 * and wakes nothing. It carries facts only, never what to do with them
 * (VAN-5042 point 14): what the hub refuses Sprout, the gate refuses.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { findReadable } from '../tracking/access.ts';
import { publicThing } from '../text/public-text.ts';
import { answerLines } from '../tracking/answer-words.ts';
import { bodyOf, people } from '../tracking/read.ts';
import { approvalOn, approvalSays } from '../tracking/approval-read.ts';
import { asks } from '../tracking/questions.ts';
import { stateOf, type KindDef } from '../tracking/kinds.ts';
import { membersOf, openMoves, type Caller, type Members } from '../tracking/gate.ts';
import type { ItemState } from '../tracking/state.ts';
import { SPROUT_AGENT } from './principal.ts';
import { workspaceSlug } from '../text/links.ts';
import { lastNoteOf, questionOf } from '../desk/stage.ts';
import { otherEndOf, outcomeOf } from '../desk/other-end.ts';
import { deskRun } from '../desk/acts.ts';
import { stateWord } from '../web/desk-model.ts';
import { listed, planOfItem, stepJob, type PlanReady, type StepJob } from '../tracking/plan-ready.ts';
import type { About, AboutRef } from './contract.ts';
import { runHref } from '../floor/words.ts';
import { builtOn } from '../tracking/built-on.ts';
import { landedOn, landedSays } from '../tracking/landed.ts';
import { climb, climbReach } from '../tracking/climb.ts';
import { rewordFirst } from '../writing/prove-judge.ts';
import { itemRepository } from './run-repository.ts';
import { aboutPlan } from './plan-refresh.ts';

/** The hub's own message that starts Sprout's first turn on a step: the person wrote nothing. */
export const STEP_OPENED = "The person pressed the step's button.";

/** The hub's own message that starts a run on an item: the person pressed Start, and wrote nothing (ORC-0077 point 11). */
export const RUN_STARTED = 'Work this item to done.';

/** The hub's own message that wakes a run that rests between turns: the person pressed Resume, or the order that carries the item started it again, and wrote nothing. */
export const RUN_RESUMED = 'Carry on with this item. Read where it and its parts stand now, then work it to done.';

/**
 * How a builder proves its work, and the ways its turn may end (VAN-3131):
 * told as it begins and each time the hub starts it again, so it never
 * waits for a day or a person's use to show that the work holds.
 */
export const TURN_ENDS = [
  'Prove each line by making it happen, now: make the event, run the job by hand, replay what happened before, or repeat it until you are sure. Never wait for a day to pass, for a schedule, or for someone to use it.',
  'End your turn only when one of these is true. Your turn that ends any other way starts again.',
  '- Every line of its Done when is met.',
  '- It waits on something the hub can see: link it (vantage_item, link waits-on), and the hub wakes you here when that ends, however long it takes. That is an item, a run (run:<catalog>#<id>), a ruling, the release of a commit (release:<host/owner/name>@<sha>), or its pipeline (pipeline:<host/owner/name>@<sha>). Never sit and watch one.',
  '- Only the person can answer: ask on the item (vantage_item with ask).',
  '- A command of yours still runs in the background and wakes you when it ends.',
].join('\n');

/** What a builder does first when commits for its item are in already: what is there is proven, never built again. */
const CHECK_FIRST = 'Before you build anything, check each open line of its Done when against what is there now, by running the check it names on the live thing. Tick each line that is true, with what the check showed (vantage_item with tick). Build only what a line that is false still lacks. When every line is true, build nothing and finish.';

/** What starting an item did: this conversation is its run. */
const STARTED = `The person pressed Start on this item: this conversation is its run. It was planned before it was handed, so work it to done without waiting on the person. The hub holds it for you while you work: move it as the hub allows.\n\n${TURN_ENDS}`;

/** Where a run builds, as a fact: the hub names the repository to the run's host, and one that can gives the run a worktree of its own (VAN-3211). */
const builtIn = (repository: string): string => `Its repository is ${repository}. The hub names it to the place this run starts in, and a place that can starts the run in a worktree of it, made for this run alone. When you start inside such a worktree, build in it and land from it, and make no other.`;

/** What opening a conversation from a card did: nothing beyond the conversation itself. */
export const OPENED = 'The person opened this conversation from the card above. Opening it moved nothing and woke nothing.';

/** Where a question of the step's is kept, as a fact (VAN-3147): the opening text carries facts, and how the step is done is the guide's (VAN-5042 point 14). */
const ASKS_ON_THE_ITEM = "A question asked on the item (vantage_item with ask) leads its page until the person answers it. One asked only in this conversation is not on the page, and is lost to it when the conversation is closed. The answer comes back here, as this conversation's next message, however long that takes; so does the ruling on a decision record proposed here.";

/** The facts of the step a conversation was opened on (VAN-5043): its job, its plan, the move that ends it, and whether an agent may make that move here. A step that decides whether the work is taken on says the move is the person's own press. */
function stepFacts(key: string, job: StepJob, plan: PlanReady | undefined, agentMay: boolean): string[] {
  const ends = job.ends;
  return [
    '',
    `## The step: ${job.step}`,
    ...(job.asks ? [job.asks] : []),
    ...(plan ? [plan.ready ? 'It is shaped: it has all the move into Ready needs.' : `It is not shaped yet: it needs ${listed(plan.missing)}.`] : []),
    ...(job.talks
      ? [`The move that ends it is the person's own press, on the item's page: whether the work is taken on or dropped is theirs alone. This step's work is a view and a pick, in a few lines, and no move out of ${job.step} unless the person then tells you to make it.`]
      : ends
        ? [`The move that ends it: ${ends.label}, to ${ends.text} (${ends.to}). ${agentMay ? 'At this step\'s level an agent may make it, as the person.' : 'At this step\'s level only a person makes it: the hub refuses it to an agent.'}`]
        : []),
    ...(job.instructions ? ['', '## How this program does the step', job.instructions] : job.guide ? [`The guide's topic on how the step is done: ${job.guide}.`] : []),
    ASKS_ON_THE_ITEM,
    '',
    `The person pressed ${job.button} on ${key}. Opening it moved nothing and woke nothing else.`,
  ];
}

/** Whether Sprout, acting for this caller, may make the move that ends the step: the gate's own answer at the step's level (VAN-3135). */
function sproutMay(job: StepJob, def: KindDef, item: ItemState, caller: Caller, members: Members): boolean {
  if (!job.ends) return false;
  const to = job.ends.to;
  return openMoves(def, item, { ...caller, agent: true, agentId: SPROUT_AGENT.id, ...(caller.fenced?.agentId === SPROUT_AGENT.id ? { fenced: undefined } : {}) }, members).some((m) => m.to === to);
}

/** A card's item as Sprout reads it; on a step, with that step's work. */
async function aboutItem(ctx: AppContext, p: Principal, key: string, step = false, start = false): Promise<Opening> {
  const f = await findReadable(ctx, p, key);
  if (f.publicly) {
    const t = await publicThing(ctx, p, f);
    return { about: { href: new URL(t.link!).pathname, title: `${f.item.key}: ${f.item.title}`, text: `${t.text}\n${OPENED}` }, itemId: f.item.id };
  }
  const s = f.item;
  const href = `/w/${encodeURIComponent(await workspaceSlug(ctx, s.workspaceId))}/work/${encodeURIComponent(s.key)}`;
  const def = f.kind.definition;
  // A question put to a request's approver is that person's alone; anyone else reads whom it waits for.
  const waits = s.questions.some((x) => !x.approval || asks(x, p));
  const approval = approvalSays(await approvalOn(ctx.dbRead, s));
  const q = waits ? await questionOf(ctx, p, f) : null;
  const end = await otherEndOf(ctx, f, q?.by ?? null, (ids) => people(ctx, ids));
  const note = await lastNoteOf(ctx, f);
  const members = await membersOf(ctx.dbRead, p.orgId, def);
  const moves = openMoves(def, s, f.caller, members);
  const answer = waits ? await outcomeOf(ctx, f, { type: 'answered' }, 'answer') : null;
  const job = step ? stepJob(def, s.state) : undefined;
  // A run the hub starts is handed what it begins from: where to read first, and what the work it waited on left (VAN-3211).
  const read = start ? [`${s.key} (its card and body)`, ...(await climb(ctx, p, await climbReach(ctx, p), { id: s.id, parentId: s.links.find((l) => l.rel === 'part-of')?.target ?? null, workspaceId: s.workspaceId, scope: s.scope }))] : [];
  const answers = start ? await answerLines(ctx.dbRead, s) : [];
  const landed = start ? landedOn(s) : undefined;
  const built = start ? await builtOn(ctx, p, s) : [];
  const repository = start ? await itemRepository(ctx, ctx.dbRead, { orgId: p.orgId, workspaceId: s.workspaceId, feature: s.labels['feature'] }) : undefined;
  // A line only days or other people could meet is reworded before the work begins, so nothing waits on it later (VAN-3131).
  const body = start ? ((await bodyOf(ctx, s)) ?? '') : '';
  const reword = start ? await rewordFirst(ctx, p.orgId, s.key, body, s.ticks) : [];
  const lines = [
    `# ${s.key}: ${s.title}`,
    `Link: ${href}`,
    `State: ${stateOf(def, s.state)?.text ?? s.state}.`,
    `Who is on the other end: ${end.line}`,
    ...(approval ? [approval] : []),
    ...(q ? ['', `## The question it asks: ${q.card.header}${q.card.multi ? ', several picks' : ''}`, ...(q.card.before ? [`What led here: ${q.card.before}`] : []), ...(q.card.why ? [`Why now: ${q.card.why}`] : []), q.card.text, ...q.card.choices.map((c, i) => `${i + 1}. ${c.label}${c.pick ? ` (the asker's pick${c.because ? `, because ${c.because}` : ''})` : ''}${c.line ? `: ${c.line}` : ''}${c.then ? ` Picking it: ${c.then}` : ''}`), ...(q.card.silent ? [q.card.silent] : [])] : []),
    ...(answers.length ? ['', '## What was answered', 'The agent before you waited for this, and you go on from it.', ...answers.map((a) => `- ${a}`)] : []),
    ...(note ? ['', `## Its last note (${note.at})`, note.text] : []),
    ...(answer ? ['', '## What an answer would cause', answer.before, `The answer clears the question and ${s.key} stays where it is.`] : []),
    ...(moves.length ? ['', '## Moves open to the person', ...moves.map((m) => `- ${m.label} (to ${m.to})`)] : []),
    ...(read.length ? ['', '## Read first', ...read.map((r) => `- ${r}`)] : []),
    ...(start && s.go?.words ? ['', '## What was said as it was started', s.go.words] : []),
    ...(landed ? ['', '## What has landed already', `${landedSays(landed)}. ${CHECK_FIRST}`] : []),
    ...(built.length ? ['', '## What it is built on', 'Each item below is work this one waited on. Its handoff is what that run left for you. Check first that this item still needs doing now that they are done: when their work finished it, report it done with that as its proof and build nothing.', ...built.map((b) => `- ${b}`)] : []),
    ...(repository ? ['', '## Where it is built', builtIn(repository)] : []),
    ...(start && def.safePlace ? ['', '## Where to prove it', def.safePlace] : []),
    ...(reword.length ? ['', ...reword] : []),
    ...(job ? stepFacts(s.key, job, await planOfItem(ctx, def, s), sproutMay(job, def, s, f.caller, members)) : ['', start ? STARTED : OPENED]),
  ];
  return { about: { href, title: `${s.key}: ${s.title}`, text: lines.join('\n'), ...(job || start ? { works: true as const } : {}) }, itemId: s.id };
}

/** What opening a conversation from a job's run did, and how its moves are put back. */
const OPENED_RUN = 'The person opened this conversation from a run of one of their jobs. Opening it moved nothing and woke nothing. A move the run made is put back with Undo in the Inbox.';

/** A job's run as Sprout reads it: how it ended, what it made, and each move it made with whether it still stands (VAN-5022). */
async function aboutRun(ctx: AppContext, p: Principal, run: string): Promise<About> {
  const r = await deskRun(ctx, p, run);
  const state = stateWord(r.state).word;
  const lines = [
    `# A run of ${r.template}`,
    `Link: ${runHref(r.run)}`,
    `Fired: ${r.at.toISOString()}. It reads ${state}${r.why ? `, because ${r.why}` : ''}.`,
    ...(r.runtime?.summary ? ['', '## How it ended', r.runtime.summary] : []),
    ...(r.report ? [`Its report: ${r.report}`] : []),
    ...(r.made.length ? ['', '## What it made', ...r.made.map((m) => `- [${m.title}](${m.href})`)] : []),
    ...(r.moves.length ? ['', '## What it moved or ticked for them', ...r.moves.map((m) => `- [${m.title}](${m.href})`)] : []),
    ...(r.undone ? [`The person already undid ${r.undone} of its moves.`] : []),
    '',
    OPENED_RUN,
  ];
  return { href: r.open ?? r.report ?? '/', title: `a run of ${r.template}`, text: lines.join('\n') };
}

/** What a conversation opened from a thing starts with, and the item it is about when it is one (VAN-5085). */
export interface Opening {
  readonly about: About;
  readonly itemId?: string;
}

/** What a conversation opened from this thing starts with, with its item. */
export async function openingOf(ctx: AppContext, p: Principal, ref: Exclude<AboutRef, { readonly thing: string }>): Promise<Opening> {
  if ('item' in ref && ref.refresh) return aboutPlan(ctx, p, ref.item);
  return 'item' in ref ? aboutItem(ctx, p, ref.item, ref.step === true, ref.start === true) : { about: await aboutRun(ctx, p, ref.run) };
}

/** What a conversation opened from this thing starts with. */
export async function aboutOf(ctx: AppContext, p: Principal, ref: Parameters<typeof openingOf>[2]): Promise<About> {
  return (await openingOf(ctx, p, ref)).about;
}

/**
 * What the conversation was opened from, while Sprout has not yet read it:
 * the newest `about` event with no turn after it. Told once, with the
 * person's first words.
 */
export async function untoldAbout(db: Db, conversationId: string): Promise<About | undefined> {
  const r = await maybe<{ about: About }>(
    db,
    `select body->'about' as about from sprout_events a where a.conversation_id = $1 and a.body->>'kind' = 'about'
       and not exists (select 1 from sprout_events t where t.conversation_id = a.conversation_id and t.seq > a.seq and t.body->>'kind' = 'turn.started')
     order by a.seq desc limit 1`,
    [conversationId],
  );
  return r?.about;
}

/** What the conversation was opened from last, read or not: the page it is about. */
export async function openedFrom(db: Db, conversationId: string): Promise<About | undefined> {
  const r = await maybe<{ about: About }>(db, `select body->'about' as about from sprout_events where conversation_id = $1 and body->>'kind' = 'about' order by seq desc limit 1`, [conversationId]);
  return r?.about;
}

/** The about as the words Sprout reads before the person's own. */
export const aboutText = (a: About): string => `[Opened from ${a.title}]\n\n${a.text}`;
