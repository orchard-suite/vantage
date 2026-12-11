/**
 * A conversation opened from a card (VAN-5039): Ask on the Desk starts one
 * with what the card showed already in it, so the person asks "what is
 * this telling me?" without moving anything. The hub writes the card's
 * facts as an `about` event: the thing and its link, who is on the other
 * end, the question and the last note, and what each answer would cause.
 * Sprout reads it once, before the person's first words. Opening it moves
 * nothing and wakes nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { findItem } from '../tracking/access.ts';
import { people } from '../tracking/read.ts';
import { stateOf } from '../tracking/kinds.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { workspaceSlug } from '../text/links.ts';
import { lastNoteOf, questionOf } from '../desk/stage.ts';
import { otherEndOf, outcomeOf } from '../desk/other-end.ts';
import { deskRun } from '../desk/acts.ts';
import { stateWord } from '../web/desk-model.ts';
import { listed, planOfItem, stepJob, type PlanReady, type StepJob } from '../tracking/plan-ready.ts';
import type { About, AboutRef } from './contract.ts';
import { runHref } from '../floor/words.ts';

/** What Sprout is told to do with a card it was opened from. */
const HOW =
  'The person opened this conversation from the card above, to ask about it. Opening it moved nothing and woke nothing. Explain what the card asks and what each answer would cause, in plain words. When they tell you their answer, or a change, make that call as them with the hub tools and say what it caused. Never accept a record, approve a proposal, or rule on anything for them: those stay acts on the Desk.';

/** What Sprout is told to do with the step it was opened on (VAN-5043): the step's work, ended by its move on the person's yes. */
function stepHow(key: string, job: StepJob, plan: PlanReady | undefined): string[] {
  const ends = job.ends;
  return [
    '',
    `## The step: ${job.step}`,
    ...(job.asks ? [job.asks] : []),
    ...(plan ? [plan.ready ? 'Its plan is ready: it has all the move into Ready needs.' : `Its plan is not ready: it needs ${listed(plan.missing)}.`] : []),
    ...(job.guide ? [`How the step is done: read ${job.guide} with vantage_read.`] : []),
    ...(ends ? [`The move that ends it: ${ends.label}, to ${ends.text} (${ends.to}).`] : []),
    '',
    `The person pressed ${job.button} on ${key} to do this step's work with you. Opening it moved nothing and woke nothing. Help them do the step: write what it lacks into the item as them with the hub tools, one change at a time, and say what each change did.${ends ? ` When the step's work is done, ask them in one line whether to ${ends.label} it; on their yes, make that move as them and say what it caused.` : ''} Never make the move before they say yes, and never accept a record, approve a proposal, or rule on anything else for them.`,
  ];
}

/** A card's item as Sprout reads it; on a step, with that step's work. */
async function aboutItem(ctx: AppContext, p: Principal, key: string, step = false): Promise<About> {
  const f = await findItem(ctx, p, key);
  const s = f.item;
  const href = `/w/${encodeURIComponent(await workspaceSlug(ctx, s.workspaceId))}/work/${encodeURIComponent(s.key)}`;
  const def = f.kind.definition;
  const waits = s.questions.length > 0;
  const q = waits ? await questionOf(ctx, p, f) : null;
  const end = await otherEndOf(ctx, f, q?.by ?? null, (ids) => people(ctx, ids));
  const note = await lastNoteOf(ctx, f);
  const moves = openMoves(def, s, f.caller, await membersOf(ctx.dbRead, p.orgId, def));
  const answer = waits ? await outcomeOf(ctx, f, { type: 'answered' }, 'answer') : null;
  const job = step ? stepJob(def, s.state) : undefined;
  const lines = [
    `# ${s.key}: ${s.title}`,
    `Link: ${href}`,
    `State: ${stateOf(def, s.state)?.text ?? s.state}.`,
    `Who is on the other end: ${end.line}`,
    ...(q ? ['', `## The question it asks: ${q.card.header}${q.card.multi ? ', several picks' : ''}`, ...(q.card.why ? [`Why now: ${q.card.why}`] : []), q.card.text, ...q.card.choices.map((c, i) => `${i + 1}. ${c.label}${c.pick ? ` (the asker's pick${c.because ? `, because ${c.because}` : ''})` : ''}${c.line ? `: ${c.line}` : ''}`)] : []),
    ...(note ? ['', `## Its last note (${note.at})`, note.text] : []),
    ...(answer ? ['', '## What an answer would cause', answer.before, `The answer clears the question and ${s.key} stays where it is. Only the person answers it, on the card or the item's page; you never answer for them.`] : []),
    ...(moves.length ? ['', '## Moves open to the person', ...moves.map((m) => `- ${m.label} (to ${m.to})`)] : []),
    ...(job ? stepHow(s.key, job, await planOfItem(ctx, def, s)) : ['', HOW]),
  ];
  return { href, title: `${s.key}: ${s.title}`, text: lines.join('\n') };
}

/** What Sprout is told to do with a job's run it was opened from. */
const HOW_RUN =
  'The person opened this conversation from a run of one of their jobs, to ask about it or to correct it. Opening it moved nothing and woke nothing. Explain what the run did and made, in plain words. When they want something it made or moved changed, make that change as them with the hub tools and say what it caused. A move the run made is put back with Undo on the Desk; say so when they ask to reverse one. Never accept a record, approve a proposal, or rule on anything for them.';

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
    HOW_RUN,
  ];
  return { href: r.open ?? r.report ?? '/', title: `a run of ${r.template}`, text: lines.join('\n') };
}

/** What a conversation opened from this thing starts with. */
export async function aboutOf(ctx: AppContext, p: Principal, ref: AboutRef): Promise<About> {
  return 'item' in ref ? aboutItem(ctx, p, ref.item, ref.step === true) : aboutRun(ctx, p, ref.run);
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
