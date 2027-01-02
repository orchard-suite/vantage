/**
 * The Desk's review stage (VAN-5017): one queue row read whole, on what it
 * changes, with the acts that answer it. Each act is a call to the hub's own
 * API that every other door makes (a ruling, a settle, a move, a release, a
 * reply), so the Desk holds no rule of its own: the stage only says which
 * call answers the row, and the hub decides as it always does.
 */
import { titleOf } from '../tracking/card-box.ts';
import { stepJob } from '../tracking/plan-ready.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Approval } from '../catalog/ask.ts';
import { START_IT, type Mine } from '../tracking/mine.ts';
import type { MentionItem } from '../mentions.ts';
import type { RunRecord } from '../tracking/state.ts';
import type { Position, RulingSuggestion } from '../decisions/types.ts';
import type { ConflictView } from '../web/conflict-page.ts';
import { findItem, findReadable, type Found } from '../tracking/access.ts';
import { askedFor } from '../tracking/came-in.ts';
import type { AskedFor } from '../tracking/came-words.ts';
import { jobsForAsker, type JobForAsker } from '../jobs/answers.ts';
import { bodyOf, people } from '../tracking/read.ts';
import { plainText } from '../decisions/lead.ts';
import { criteriaOf, type Criterion } from '../tracking/criteria.ts';
import { classOf, stateOf, takesBack } from '../tracking/kinds.ts';
import { cardFactsOf, waysOf } from './card-facts.ts';
import { startCardOf } from '../sprout/start-card.ts';
import { askCard } from '../decisions/ask.ts';
import { isSolvedAsk } from '../tracking/hub-questions.ts';
import { askedOf, asks, cardOf, mayAnswer, questionFor, stepsFor, type AskCard, type QuestionCard } from '../tracking/questions.ts';
import { foundSteps, stepLooks } from '../tracking/step-checks.ts';
import { asksNote, membersOf, openMoves, type MoveOption } from '../tracking/gate.ts';
import { isRequest } from '../tracking/risk.ts';
import type { ReviewCard } from '../review/contract.ts';
import { draftsOn } from '../page-comments/store.ts';
import { reviewLayer } from '../review/read.ts';
import { isTriageMove, movesOnFirst } from '../tracking/triage-states.ts';
import { proposalView } from '../tracking/proposal.ts';
import type { ChangeCard } from '../tracking/proposal-card.ts';

export type { ChangeCard };
import { agentsShown } from '../auth/agents-shown.ts';
import { readDecision } from '../decisions/read.ts';
import { splitDecision } from '../decisions/lead.ts';
import { recordAsk, recordCase, type RecordCase, type Rest } from './record-case.ts';
import { conflictView } from '../web/conflict-view.ts';
import { isChallenge } from '../conflicts/challenge.ts';
import { BY_AGENT } from '../conflicts/settle.ts';
import { workspaceSlug } from '../text/links.ts';
import { batchOf, type Asker, type DeskRow } from './queue.ts';
import { batchWaitingOn, type BatchRow } from '../decisions/batch.ts';
import { runHistory, type RunHistory } from './history.ts';
import { gateActs, gateId, isRelease, waitingGates, type Gate } from './gates.ts';
import { personBody, spotActs, subjectKey } from '../web/insight-view.ts';
import { isSpotCard } from '../insights/settle.ts';
import { groundOf } from '../tracking/ground.ts';
import { newestEvent } from '../tracking/newest-event.ts';
import { FATE_TEXT, workOfRevision } from '../tracking/ruling-work.ts';
import { filesOf, type ItemFile } from '../tracking/item-pages.ts';
import { needsOf, type ActNeeds } from './needs.ts';
import { publicAsk } from './public-stage.ts';
import { repeatOf, type Repeat } from './repeats.ts';
import { closedMoves, otherEndOf, outcomeOf, type ActEffect, type Closed, type OtherEnd, type Outcome } from './other-end.ts';

/** A waiting revision on its record's card (VAN-3087): why, what it changes on the record as it reads now, and, when it came back to its proposer, what changed in the record since. */
export interface RevisionChange {
  readonly why: string;
  /** What the hub did with it since it was proposed, as a sentence; null when the record has not moved. */
  readonly says: string | null;
  readonly diff: readonly string[];
  readonly since: readonly string[] | null;
  /** What Accept does to each open item under the record, when its proposer marked any; absent otherwise. */
  readonly work?: { readonly rows: readonly Rest[]; readonly hidden: number };
}

/** One act on the stage: the call it makes, and what the reader adds to it. */
export interface Act {
  readonly label: string;
  /** The key that runs it on a desktop: a approves or opens, d declines or sends back, f finishes, s skips. */
  readonly key?: 'a' | 'd' | 'n' | 'f' | 's';
  readonly icon: 'check' | 'left' | 'close' | 'chat' | 'enter';
  /** A move, an answer, or a release posts; a hand-back to an agent puts the item's field. */
  readonly method: 'POST' | 'PUT';
  readonly api: string;
  readonly body: Readonly<Record<string, unknown>>;
  /** The body field the note box fills, as a dotted path; with `needsNote` the act waits for words. */
  readonly note?: string;
  readonly needsNote?: boolean;
  /** The body field the ticked parts fill: `true` when every part is ticked, else their ids. */
  readonly ticks?: string;
  readonly primary?: boolean;
  /** What pressing it will cause, and what it did once it lands (VAN-5039). */
  readonly outcome?: Outcome;
  /** Where it leads, in a few words under its label: the state it moves to, or who reads it. */
  readonly result?: string;
  /** What its move needs that the item lacks: inputs the card shows, and what only the item's page gives (VANR-392). */
  readonly needs?: ActNeeds;
  /** Where it is done instead of pressed here: the owning system's page, for an act only the person's own sign-in there makes. */
  readonly href?: string;
  /** What the note box asks for when this act is picked, where the words it needs are not a reason: a person, say. */
  readonly noteAsk?: { readonly label: string; readonly placeholder: string };
}

/** Who is on the other end of an item's card, and the moves the reader may expect and may not make (VAN-5039). */
export interface Ends {
  readonly end: OtherEnd;
  readonly closed: readonly Closed[];
  /** The Sprout button of the step the item stands in, where that step's work is a person's (VAN-5043); Ask where it has none. */
  readonly step?: string;
}

export interface ItemFacts {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly href: string;
  readonly owner: string | null;
  readonly holders: readonly string[];
  /** Its body's first paragraph, as plain words. */
  readonly excerpt: string;
  /** What done looks like: its criteria, each with the tick that met it (VAN-0007). */
  readonly done: readonly Criterion[];
  /** The newest agent run that acted on it: its steps, time, and spend. */
  readonly history: RunHistory | null;
  /** Who asked for it, when the reader did not file it (VAN-5039). */
  readonly asked?: AskedFor;
  /** On an open request: the jobs that already do what it asks, as each stands for its asker (VAN-3155). */
  readonly jobs?: readonly JobForAsker[];
}

export type Stage = BareStage & {
  /** The one question the card asks its reader, as its headline. */
  readonly ask: string;
};

type BareStage =
  | { readonly form: 'record'; readonly row: DeskRow; readonly lead: string; readonly rest: string; readonly case: RecordCase; readonly position: Position | null; readonly changes: readonly string[]; readonly acts: readonly Act[]; readonly revision?: RevisionChange; /** What it asks its person (VAN-0024): the card is the ruling, so it has no acts of its own. */ readonly card?: AskCard }
  | { readonly form: 'conflict'; readonly row: DeskRow; readonly view: ConflictView; readonly acts: readonly Act[] }
  | { readonly form: 'batch'; readonly row: DeskRow; readonly batch: string; readonly rows: readonly BatchRow[]; readonly acts: readonly Act[] }
  | ({ readonly form: 'question'; readonly row: DeskRow; readonly card: AskCard; readonly by: Asker; readonly at: string; readonly item: ItemFacts; readonly note: LastNote | null; readonly acts: readonly Act[] } & Ends)
  | ({ readonly form: 'proposal'; readonly row: DeskRow; readonly reason: string; readonly evidence: readonly string[]; readonly cards: readonly ChangeCard[]; /** Why each change that can no longer be made is left out. */ readonly gone: readonly string[]; readonly stale: readonly string[]; readonly item: ItemFacts; readonly acts: readonly Act[] } & Ends)
  | { readonly form: 'insight'; readonly row: DeskRow; readonly lead: string; readonly seen: readonly string[]; readonly about: ItemFacts | null; readonly acts: readonly Act[] }
  | ({ readonly form: 'move'; readonly row: DeskRow; readonly item: ItemFacts; readonly moves: readonly string[]; readonly acts: readonly Act[]; /** The item it may repeat, read side by side, for work nobody started. */ readonly repeat: Repeat | null; /** It sits in its kind's first state, not started: new work its reader takes on or turns down. */ readonly opening: boolean } & Ends)
  | { readonly form: 'approval'; readonly row: DeskRow; readonly approval: Approval; readonly acts: readonly Act[]; readonly elsewhere: boolean }
  | { readonly form: 'gate'; readonly row: DeskRow; readonly gate: Gate; readonly acts: readonly Act[] }
  | { readonly form: 'review'; readonly row: DeskRow; readonly review: ReviewCard; readonly acts: readonly Act[] }
  | { readonly form: 'mention'; readonly row: DeskRow; readonly mention: MentionItem; readonly acts: readonly Act[] }
  | ({ readonly form: 'check'; readonly row: DeskRow; readonly item: ItemFacts; readonly run: RunRecord | null; readonly proof: readonly string[]; readonly acts: readonly Act[] } & Ends);

const itemApi = (key: string, verb: string): string => `/api/v1/items/${encodeURIComponent(key)}/${verb}`;
const EXCERPT = 200;

/** The first paragraph of some Markdown, as plain words. */
export const firstPara = (text: string): string =>
  text.replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/).map((x) => plainText(x).replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim()).find((x) => x) ?? '';

/** The first paragraph of a body, above its first section, as plain words cut to the excerpt's length. */
export function excerptOf(body: string): string {
  const para = firstPara(body.split(/^## /m)[0] ?? '');
  return para.length > EXCERPT ? `${para.slice(0, EXCERPT - 3).trimEnd()}...` : para;
}

/** A team's name, or a plain word when it is not at hand. */
async function teamName(ctx: AppContext, p: Principal, id: string): Promise<string> {
  const t = (await ctx.dbRead.query<{ name: string }>('select name from teams where org_id = $1 and id = $2', [p.orgId, id]))[0];
  return t ? `team ${t.name}` : 'a team';
}

async function factsOf(ctx: AppContext, p: Principal, f: Found, href: string): Promise<ItemFacts> {
  const s = f.item;
  const ids = [...(s.owner?.kind === 'user' ? [s.owner.id] : []), ...s.holders];
  const body = await bodyOf(ctx, s);
  const [named, asked, jobs] = await Promise.all([people(ctx, ids), askedFor(ctx, f), isRequest(f.kind.definition) ? jobsForAsker(ctx, p, f, body, await movesOf(ctx, p, f)) : []]);
  return {
    ...(asked ? { asked } : {}),
    ...(jobs.length ? { jobs } : {}),
    key: s.key,
    title: s.title,
    state: stateOf(f.kind.definition, s.state)?.text ?? s.state,
    href,
    owner: s.owner ? (s.owner.kind === 'user' ? (named.get(s.owner.id) ?? null) : await teamName(ctx, p, s.owner.id)) : null,
    holders: s.holders.map((h) => named.get(h) ?? h),
    excerpt: excerptOf(body),
    done: criteriaOf(body, s.ticks),
    history: await runHistory(ctx, p, s.id),
  };
}

/** The reader's open moves on an item, and the one that ends it (a done class) and one that sends it back. */
async function movesOf(ctx: AppContext, p: Principal, f: Found): Promise<MoveOption[]> {
  return openMoves(f.kind.definition, f.item, f.caller, await membersOf(ctx.dbRead, p.orgId, f.kind.definition));
}

/** What an act does to its item, read from the call it makes. */
function effectOf(a: Act): ActEffect | undefined {
  if (a.api.endsWith('/release')) return { type: 'released' };
  if (a.api.endsWith('/answer')) return { type: 'answered' };
  if (a.api.endsWith('/move') && typeof a.body['to'] === 'string') return { type: 'moved', to: a.body['to'] };
  return undefined;
}

/** Each act on the item with what it will cause (VAN-5039), and what its move needs that the item lacks (VANR-392). */
async function withOutcomes(ctx: AppContext, f: Found, acts: readonly Act[]): Promise<Act[]> {
  const moving = acts.some((a) => effectOf(a)?.type === 'moved');
  const [members, ground] = moving ? await Promise.all([membersOf(ctx.dbRead, f.item.orgId, f.kind.definition), groundOf(ctx, f.item)]) : [undefined, undefined];
  return Promise.all(acts.map(async (a) => {
    const e = effectOf(a);
    if (!e) return a;
    const needs = e.type === 'moved' && members && ground ? await needsOf(ctx, f, e.to, members, ground) : undefined;
    const result = a.result ?? (e.type === 'moved' ? `to ${stateOf(f.kind.definition, e.to)?.text ?? e.to}` : e.type === 'released' ? 'the agent lets go' : 'goes to whoever asked');
    return { ...a, result, outcome: await outcomeOf(ctx, f, e, e.type === 'answered' || /answer/i.test(a.label) ? 'answer' : a.note ? 'note' : 'move'), ...(needs ? { needs, ...(needs.note ? { needsNote: true } : {}) } : {}) };
  }));
}

/** Who is on the other end of an item's card, and the moves the reader may expect and may not make. */
async function endsOf(ctx: AppContext, p: Principal, f: Found, asker: Asker | null): Promise<Ends> {
  const members = await membersOf(ctx.dbRead, p.orgId, f.kind.definition);
  const job = stepJob(f.kind.definition, f.item.state);
  return { end: await otherEndOf(ctx, f, asker, (ids) => people(ctx, ids)), closed: closedMoves(f.kind.definition, f.item, f.caller, members, await groundOf(ctx, f.item)), ...(job ? { step: job.button } : {}) };
}

const doneMove = (f: Found, moves: readonly MoveOption[]): MoveOption | undefined => moves.find((m) => classOf(f.kind.definition, m.to) === 'done');
/** A move back: to a state the lifecycle lists before the item's own, short of done or parked. A move on is never offered as a send back. */
const backMove = (f: Found, moves: readonly MoveOption[]): MoveOption | undefined => {
  const at = (id: string): number => f.kind.definition.states.findIndex((s) => s.id === id);
  return moves.find((m) => { const c = classOf(f.kind.definition, m.to); return (c === 'not-started' || c === 'in-progress') && at(m.to) < at(f.item.state); });
};

/** The act that makes one move: the note box fills its note, and a move its lifecycle says needs a note waits for words. */
const moveAct = (api: string, m: MoveOption, act: Pick<Act, 'label' | 'key' | 'icon' | 'primary'>): Act => ({ ...act, method: 'POST', api, body: { to: m.to }, note: 'note', ...(asksNote(m.needs) ? { needsNote: true } : {}) });

/** The open question on the item for the reader (VAN-3137), as the chat's question card draws it (VAN-3142), who asked it, and when. */
export async function questionOf(ctx: AppContext, who: Principal | { readonly userId: string; readonly teamIds: readonly string[] }, f: Found): Promise<{ card: QuestionCard; by: Asker; at: string }> {
  const q = questionFor(f.item, who);
  if (!q) return { card: cardOf({ id: '', text: 'It waits on your answer.' }), by: { kind: 'hub' }, at: f.item.updatedAt };
  const ref = { agent: q.agent, run: q.run };
  const agent = q.agent ? (await agentsShown(ctx.dbRead, f.item.orgId, [ref]))(ref) : undefined;
  const person = q.by ? (await people(ctx, [q.by])).get(q.by) : undefined;
  const by: Asker = agent ? { kind: 'agent', name: agent.label, shown: agent, live: !!f.item.claim } : person ? { kind: 'person', name: person } : { kind: 'hub' };
  // The hub writes what led here, what each answer starts, and what stays stuck (VAN-0014 point 2).
  // Every open step on the item that asks the reader is one card, a button for each (VAN-3188).
  const looks = q.step ? await stepLooks(ctx, f.item) : undefined;
  const steps = q.step ? stepsFor(f.item, who).map((s) => (looks?.has(s.id) ? { ...s, look: looks.get(s.id) } : s)) : [];
  const found = steps.length ? await foundSteps(ctx.dbRead, f.item.id) : [];
  // A Start card names the templates its reader may start the work on.
  const start = q.start && 'orgId' in who ? { start: await startCardOf(ctx, who, f, q.start) } : {};
  return { card: { ...cardOf(q), ...start, ...(steps.length ? { steps } : {}), ...(found.length ? { found } : {}), ...(await cardFactsOf(ctx, f, q)), ...(await waysOf(ctx, f.item, q.id, q.step ? who : undefined)) }, by, at: q.at };
}

/**
 * Every open ask on the item, a card each, since any one of them holds the
 * work: the reader's own first, newest first, their steps on one card, then
 * the ones that ask someone else and that the reader may answer too.
 */
export async function questionsOf(ctx: AppContext, who: Principal | { readonly userId: string; readonly teamIds: readonly string[] }, f: Found): Promise<QuestionCard[]> {
  const open = [...f.item.questions].reverse();
  const mine = open.filter((q) => asks(q, who));
  const steps = mine.filter((q) => q.step);
  const others = open.filter((q) => !mine.includes(q) && !q.gate && !q.approval && !isSolvedAsk(q) && (!mine.length || mayAnswer(f, q, who)));
  const cards = [...mine.filter((q) => !q.step || q === steps[0]).map((q) => (q.step ? f.item.questions.filter((x) => steps.includes(x)) : [q])), ...others.map((q) => [q])];
  // Only approvers are asked, and the reader is none of them: the item's own card says whom it waits for (item-acts.ts). Whether it is solved holds nothing up.
  if (!cards.length && open.every((q) => q.approval || isSolvedAsk(q))) return [];
  if (!cards.length) return [(await questionOf(ctx, who, f)).card]; // A start's yes, asked of someone else: it says that it waits.
  return Promise.all(cards.map(async (questions) => (await questionOf(ctx, who, { ...f, item: { ...f.item, questions } })).card));
}

/** A question's card with where its answer goes and what the answer starts, as the Inbox and an agent's panel draw it whole. */
export async function askCardOf(ctx: AppContext, f: Found, key: string, card: QuestionCard): Promise<AskCard> {
  const outcome = card.id ? await outcomeOf(ctx, f, { type: 'answered' }, 'answer') : undefined;
  return { ...card, id: card.id || null, api: itemApi(key, 'answer'), ...(card.id && !card.start && !('kind' in card) ? { pictures: true as const } : {}), ...(outcome ? { outcome } : {}) };
}

/** The newest note on an item: what an agent that let go says is left (VAN-5024). */
export interface LastNote {
  readonly text: string;
  readonly at: string;
  /** The item's files, when its words embed one. */
  readonly files?: readonly ItemFile[];
}

export async function lastNoteOf(ctx: AppContext, f: Found): Promise<LastNote | null> {
  const n = await newestEvent<{ at: Date; text: string | null }>(ctx.dbRead, 'note', f.item.id);
  if (!n?.text) return null;
  const files = n.text.includes('![') ? await filesOf(ctx, f) : [];
  return { text: n.text, at: new Date(n.at).toISOString(), ...(files.length ? { files } : {}) };
}

/** The newest run record the item carries, and its proof links. */
async function runOf(ctx: AppContext, f: Found): Promise<RunRecord | null> {
  const r = await newestEvent<{ run: RunRecord | null }>(ctx.dbRead, 'ran', f.item.id);
  return r?.run ?? null;
}

/** How much of a card to read: all of it for the Inbox, or for Today only its acts and a question's card, which is all Today draws. */
export type Depth = 'whole' | 'acts';

/** What a card reads past its acts: the item's facts, who is on the other end, the item it may repeat, its newest note, and its run. */
interface Extras {
  readonly facts: (f: Found, href: string) => Promise<ItemFacts>;
  readonly ends: (f: Found, asker: Asker | null) => Promise<Ends>;
  readonly repeat: (f: Found) => Promise<Repeat | null>;
  readonly note: (f: Found) => Promise<LastNote | null>;
  readonly run: (f: Found) => Promise<RunRecord | null>;
}

/** A card read only for its acts holds the item's own fields and nothing read past them. */
const ACTS_ONLY: Extras = {
  facts: async (f, href) => ({ key: f.item.key, title: f.item.title, state: f.item.state, href, owner: null, holders: [], excerpt: '', done: [], history: null }),
  ends: async () => ({ end: { where: 'nobody', line: '' }, closed: [] }),
  repeat: async () => null,
  note: async () => null,
  run: async () => null,
};

function extrasOf(ctx: AppContext, p: Principal, depth: Depth): Extras {
  if (depth === 'acts') return ACTS_ONLY;
  return { facts: (f, href) => factsOf(ctx, p, f, href), ends: (f, asker) => endsOf(ctx, p, f, asker), repeat: (f) => repeatOf(ctx, p, f), note: (f) => lastNoteOf(ctx, f), run: (f) => runOf(ctx, f) };
}

/** The item a finding is about, when its subject names one the reader may see. */
async function subjectItem(ctx: AppContext, p: Principal, subject: unknown): Promise<Found | undefined> {
  const key = subjectKey(subject);
  return key ? findItem(ctx, p, key).catch(() => undefined) : undefined;
}

/**
 * What the hub noticed, as a person decides it: what it means, what it saw,
 * the item it is about, and two plain choices. Follow up links that item
 * came-from the insight, which ends it as acted on (insight.ts); Nothing to
 * do dismisses it with the reader's reason, so the same facts never raise
 * it again.
 */
async function insightStage(ctx: AppContext, p: Principal, row: DeskRow, x: Extras): Promise<BareStage> {
  const f = await findItem(ctx, p, row.key);
  const { lead, rest } = personBody(await bodyOf(ctx, f.item));
  const seen = rest.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim());
  const s = await subjectItem(ctx, p, f.item.labels['subject']);
  const about = s ? await x.facts(s, `/w/${encodeURIComponent(await workspaceSlug(ctx, s.item.workspaceId))}/work/${encodeURIComponent(s.item.key)}`) : null;
  const dismiss = (await movesOf(ctx, p, f)).find((m) => classOf(f.kind.definition, m.to) === 'parked');
  const spot = isSpotCard(f.item.labels) ? await spotActs(ctx, f) : {};
  const acts: Act[] = [
    ...(spot.draft ? [{ label: 'Have an agent draft it', key: 'a' as const, icon: 'chat' as const, method: 'POST' as const, api: spot.draft, body: {}, primary: true, result: 'an agent drafts the page' }] : []),
    ...(spot.owner && spot.unowned ? [{ label: 'I own it', icon: 'check' as const, method: 'POST' as const, api: spot.owner, body: { owner: 'me' }, ...(spot.draft ? {} : { key: 'a' as const, primary: true }), result: 'you answer for it' }] : []),
    ...(about ? [{ label: `Follow up in ${about.key}`, key: 'a' as const, icon: 'check' as const, method: 'POST' as const, api: itemApi(about.key, 'links'), body: { rel: 'came-from', target: row.key }, primary: true, result: `a lead on ${about.key}` }] : []),
    ...(dismiss ? [{ ...moveAct(itemApi(row.key, 'move'), dismiss, { label: isSpotCard(f.item.labels) ? 'It is fine as it is' : 'Nothing to do', key: 'd', icon: 'close', ...(about || spot.draft || (spot.owner && spot.unowned) ? {} : { primary: true }) }), result: 'never raised again' }] : []),
  ];
  return { form: 'insight', row, lead, seen, about, acts };
}

/** The stage of a request its reader sees in public alone: the question it puts to them, or the moves their row names. */
async function publicItemStage(ctx: AppContext, p: Principal, f: Found, row: DeskRow, why: readonly string[]): Promise<BareStage> {
  const a = await publicAsk(ctx, p, f, row.href);
  if (a.card) return { form: 'question', row, card: a.card, by: row.who, at: row.at, item: a.item, note: null, acts: [], ...a.ends };
  const acts = a.moves.filter((m) => why.includes(m.label)).map((m, i) => ({ ...moveAct(itemApi(row.key, 'move'), m, { label: m.label[0]!.toUpperCase() + m.label.slice(1), icon: 'check', ...(i === 0 ? { key: 'a' as const, primary: true } : {}) }), result: `to ${m.toText}` }));
  return { form: 'move', row, item: a.item, moves: acts.map((x) => x.label), acts, repeat: null, opening: false, ...a.ends };
}

/** An item's stage; `why` is what the item waits on the reader to do (Mine's waiting). */
async function itemStage(ctx: AppContext, p: Principal, row: DeskRow, why: readonly string[], x: Extras): Promise<BareStage> {
  const f = await findReadable(ctx, p, row.key);
  if (f.publicly) return publicItemStage(ctx, p, f, row, why);
  const item = await x.facts(f, row.href);
  // No card offers triage itself: it is an agent's job, and no space has the agent yet (VANR-392).
  const moves = (await movesOf(ctx, p, f)).filter((m) => !isTriageMove(f.kind.definition, { from: f.item.state, to: m.to }));
  const move = itemApi(row.key, 'move');
  if (row.form === 'question') {
    // An answer clears the question and moves nothing (VAN-3137); the chat's question card takes it, a choice or words (VAN-3142).
    const q = await questionOf(ctx, p, f);
    const acts: Act[] = f.item.claim ? [{ label: 'Stop the agent', icon: 'close', method: 'POST', api: itemApi(row.key, 'release'), body: {} }] : [];
    const card = await askCardOf(ctx, f, row.key, q.card);
    return { form: 'question', row, card, by: q.by, at: q.at, item, note: await x.note(f), acts: await withOutcomes(ctx, f, acts), ...(await x.ends(f, q.by)) };
  }
  if (row.form === 'proposal') {
    const v = await proposalView(ctx, p, f.item, await bodyOf(ctx, f.item), []);
    const { cards, stale } = v;
    const gone = v.gone.map((g) => g.why);
    // With nothing left to approve, the worker's pass withdraws it (proposal-spent.ts); the card says so until it does.
    const reason = cards.length ? v.reason : 'Nothing in this roadmap change is left to approve.';
    const decline = moves.find((m) => classOf(f.kind.definition, m.to) === 'parked');
    const acts: Act[] = [
      // A stale one is approved as it reads now (VAN-3177): each card shows its change against the plan now.
      ...(cards.length && doneMove(f, moves) ? [{ label: stale.length ? 'Approve as it reads now' : 'Approve', key: 'a' as const, icon: 'check' as const, method: 'POST' as const, api: move, body: {}, ticks: 'accept', primary: true, result: 'the roadmap changes' }] : []),
      ...(decline ? [{ label: 'Send back with a note', key: 'd' as const, icon: 'left' as const, method: 'POST' as const, api: move, body: { to: decline.to }, note: 'note', needsNote: true }] : []),
      { label: 'Ask', icon: 'chat' as const, method: 'POST' as const, api: move, body: {}, note: 'ask', needsNote: true, result: 'moves nothing' },
    ];
    return { form: 'proposal', row, reason, evidence: v.evidence, cards, gone, stale, item, acts: await withOutcomes(ctx, f, acts), ...(await x.ends(f, row.who)) };
  }
  if (row.form === 'task') {
    // A step is finished in one act (VAN-3139): Done, with a note if the reader likes one. Nobody waits on an answer.
    const done = doneMove(f, moves);
    const acts: Act[] = done ? [moveAct(move, done, { label: 'Done', key: 'a', icon: 'check', primary: true })] : [];
    return { form: 'move', row, item, moves: done ? [done.label] : [], acts: await withOutcomes(ctx, f, acts), repeat: null, opening: false, ...(await x.ends(f, row.who)) };
  }
  if (row.form === 'move') {
    // Every move the row names is an act on the card (VANR-392), the first on its key, so the card offers what its line says.
    const named = moves.filter((m) => why.includes(m.label) || why.includes(`move it to ${m.toText}`));
    // A move that takes work back is never the card's ask (VANR-398); approved work nobody started offers its start alone.
    const onward = moves.filter((m) => !takesBack(f.kind.definition, { from: f.item.state, to: m.to }));
    // The card offers a move only when its row names one (VAN-3188): the hub picks none for the reader, and never asks them to put aside work that is under way.
    const wanted = named.length ? movesOnFirst(f.kind.definition, named) : why.includes(START_IT) ? onward.slice(0, 1) : [];
    const back = wanted.length && !why.includes(START_IT) ? backMove(f, moves.filter((m) => !wanted.includes(m))) : undefined;
    const acts: Act[] = [
      ...wanted.map((m, i) => moveAct(move, m, { label: m.label[0]!.toUpperCase() + m.label.slice(1), icon: 'check', ...(i === 0 ? { key: 'a' as const, primary: true } : {}) })),
      ...(back ? [{ label: 'Send back with a note', key: 'd' as const, icon: 'left' as const, method: 'POST' as const, api: move, body: { to: back.to }, note: 'note', needsNote: true }] : []),
      // A question is no move (VAN-3137): the decider asks whoever the item would ask, when that is someone else.
      ...(askedOf(f.kind.definition, f.item).some((o) => o.kind !== 'user' || o.id !== p.userId) ? [{ label: 'Ask', icon: 'chat' as const, method: 'POST' as const, api: move, body: {}, note: 'ask', needsNote: true, result: 'moves nothing' }] : []),
    ];
    const opening = f.kind.definition.states[0]?.id === f.item.state && f.item.class === 'not-started';
    return { form: 'move', row, item, moves: wanted.map((m) => m.label), acts: await withOutcomes(ctx, f, acts), repeat: await x.repeat(f), opening, ...(await x.ends(f, row.who)) };
  }
  // A check: what proves it, and the act that ends it.
  const done = doneMove(f, moves);
  const acts: Act[] = [];
  // Free to start: its first move on, short of done or parked, starts it.
  const start = row.form === 'freed' ? moves.find((m) => !['done', 'parked'].includes(classOf(f.kind.definition, m.to) ?? '')) : undefined;
  if (start) acts.push(moveAct(move, start, { label: start.label[0]!.toUpperCase() + start.label.slice(1), key: 'a', icon: 'check', primary: true }));
  else if (done) acts.push(moveAct(move, done, { label: 'Report done', key: 'a', icon: 'check', primary: true }));
  // A stopped run's item starts again with the agent that stopped, where it stopped, as Builders' Restart does; only its owner hands an item to an agent.
  if (row.form === 'stopped' && f.item.resume && f.item.owner?.kind === 'user' && f.item.owner.id === p.userId) acts.push({ label: 'Start it again', icon: 'enter', method: 'PUT', api: '/api/v1/items', body: { item: row.key, delegate: f.item.resume.agentId }, result: 'its agent starts on it again next time' });
  if (row.form === 'stopped' && f.item.holders.includes(p.userId)) acts.push({ label: 'Give it back', icon: 'close', method: 'POST', api: itemApi(row.key, 'release'), body: {} });
  const proof = f.item.links.filter((l) => l.rel === 'proof').map((l) => l.target);
  return { form: 'check', row, item, run: await x.run(f), proof, acts: await withOutcomes(ctx, f, acts), ...(await x.ends(f, row.who)) };
}

/**
 * The approval's acts the Desk can run: those that ask nothing, or one line of words the note box gives. One the catalog
 * says needs the person's own sign-in leads to the record's page, where their sign-in makes it.
 */
function approvalActs(a: Approval): Act[] {
  const out: Act[] = [];
  a.actions.forEach((act, i) => {
    if (act.ownSignIn) {
      if (a.url) out.push({ label: `${act.title} in ${a.source}`, ...(i === 0 ? { primary: true } : {}), icon: 'enter', method: 'POST', api: '/api/v1/approvals/act', body: { key: a.key, action: act.id, inputs: {} }, href: a.url, result: 'with your own sign-in' });
      return;
    }
    const inputs = Object.entries(act.inputs);
    const text = inputs.length === 1 && !inputs[0]![1].many && ['string', 'text', 'markdown'].includes(inputs[0]![1].type) ? inputs[0]! : undefined;
    if (inputs.length && !text) return;
    out.push({ label: act.title, ...(i === 0 ? { key: 'a' as const, primary: true } : i === 1 ? { key: 'd' as const } : {}), icon: i === 0 ? 'check' : 'left', method: 'POST', api: '/api/v1/approvals/act', body: { key: a.key, action: act.id, inputs: {} }, ...(text ? { note: `inputs.${text[0]}`, ...(text[1].required ? { needsNote: true } : {}) } : {}) });
  });
  return out;
}

/** A record's two rulings; where a suggested ruling stands, its act leads with the note it wrote filled in (VAN-3158). */
function rulingActs(api: string, g: RulingSuggestion | undefined): Act[] {
  const pick = (r: 'accept' | 'decline'): Pick<Act, 'needs' | 'primary'> => (g?.ruling === r ? { primary: true, needs: { inputs: [], note: r === 'decline', elsewhere: [], met: [], suggestion: { by: g.by, note: g.note } } } : {});
  const accept: Act = { label: 'Accept', key: 'a', icon: 'check', method: 'POST', api, body: { accept: true }, note: 'note', result: 'it binds from now on', ...(g ? pick('accept') : { primary: true }) };
  const decline: Act = { label: 'Decline with a note', key: 'd', icon: 'close', method: 'POST', api, body: {}, note: 'decline', needsNote: true, result: 'back to its writer', ...(g ? pick('decline') : {}) };
  return g?.ruling === 'decline' ? [decline, accept] : [accept, decline];
}

/** A batch's three acts, each on the rows the reader ticks: accept, decline with why, or send to the person who decides them. */
function batchActs(api: string, batch: string): Act[] {
  return [
    { label: 'Accept', key: 'a', icon: 'check', method: 'POST', api, body: { batch, accept: true }, note: 'note', ticks: 'refs', primary: true, result: 'each binds from now on' },
    { label: 'Decline', key: 'd', icon: 'close', method: 'POST', api, body: { batch }, note: 'decline', needsNote: true, ticks: 'refs', result: 'back to their writer' },
    { label: 'Send', key: 'n', icon: 'enter', method: 'POST', api, body: { batch }, note: 'send', needsNote: true, ticks: 'refs', noteAsk: { label: 'Who decides them?', placeholder: 'Their address, or the name the hub shows for them' }, result: 'they wait on that person' },
  ];
}

async function bareStage(ctx: AppContext, p: Principal, row: DeskRow, m: Mine, mentions: readonly MentionItem[], x: Extras): Promise<BareStage> {
  switch (row.form) {
    case 'batch': {
      const at = batchOf(row.id);
      if (!at) throw new Error(`not a batch: ${row.id}`);
      const api = `/api/v1/registries/${encodeURIComponent(at.registry)}/batch/rule`;
      return { form: 'batch', row, batch: at.batch, rows: await batchWaitingOn(ctx, p, at.registry, at.batch), acts: batchActs(api, at.batch) };
    }
    case 'record': {
      const d = await readDecision(ctx, p, row.key);
      const parts = splitDecision(d.decision);
      const api = `/api/v1/decisions/${encodeURIComponent(row.key)}/rule`;
      const changes = [...(d.supersedes ? [`It supersedes ${d.supersedes.ref}.`] : [])];
      const asks = d.ask && d.status === 'proposed' ? askCard({ ref: d.ref, ask: d.ask, askFirst: d.askFirst }) : undefined;
      // A revision that came back to its proposer is written again or dropped, never accepted (VAN-3087).
      const rev = d.status === 'accepted' ? d.revision : null;
      const says = rev?.clash ? 'The record changed in the same lines since you proposed this, so the hub could not carry it over. Ask your agent to write it again, or drop it.' : rev?.moved ? 'The record changed since this was proposed. These lines are the change on the record as it reads now.' : null;
      const acts: Act[] = asks ? [] : rev?.clash ? [{ label: 'Drop it', key: 'd', icon: 'close', method: 'POST', api, body: {}, note: 'decline', needsNote: true, result: 'the record stays as it is' }] : rulingActs(api, d.waitsOn?.suggested);
      const work = rev?.touches && !rev.clash ? await workOfRevision(ctx, p, { id: d.id, ref: d.ref }, rev.touches) : null;
      return { form: 'record', row, lead: parts.lead || d.title, rest: parts.rest, case: await recordCase(ctx, p, d), position: d.position ?? null, changes, acts, ...(rev ? { revision: { why: rev.why, says, diff: rev.diff, since: rev.clash, ...(work ? { work: { rows: work.items.map((i) => ({ rel: FATE_TEXT[i.fate], key: i.key, title: i.title, href: i.url })), hidden: work.hidden } } : {}) } } : {}), ...(asks ? { card: asks } : {}) };
    }
    case 'conflict': {
      const view = await conflictView(ctx, p, Number(row.id.slice('conflict:'.length)));
      const api = `/api/v1/conflicts/${view.c.number}/rule`;
      const fresh = view.c.ruling !== 'declined' && view.c.pick;
      // A challenge to one record (VAN-0015): its ruler changes the record, or rules that it stands and says why.
      const one = isChallenge(view.c);
      // Read with the other challenges to its record, each act rules them all: one ask, one ruling (VAN-0015 point 4).
      const n = view.together?.length ? view.together.length + 1 : 0;
      const all = n ? { all: true } : {};
      // A challenge's ruler may keep the record with no words: the case its filer made for it is the reason.
      const none: Act = one
        ? { label: 'It stands', key: 'n', icon: 'close', method: 'POST', api, body: { none: '', ...all }, note: 'none', result: n ? `the record stands against all ${n}, and none is raised again` : 'the record stands, and this is not raised again' }
        : { label: 'Not a conflict', key: 'n', icon: 'close', method: 'POST', api, body: {}, note: 'none', needsNote: true, result: 'closes it' };
      // A fix an agent made alone is news: its ruler takes it back in one act (VAN-3190).
      if (view.c.state !== 'open') return { form: 'conflict', row, view, acts: view.rules && view.c.ruled_by === BY_AGENT ? [{ label: view.c.state === 'dismissed' ? 'Open it again' : 'Undo this fix', icon: 'left', method: 'POST', api, body: { undo: true }, result: 'the old words go back, and the conflict opens again' }] : [] };
      const acts: Act[] = !view.rules
        ? []
        : !fresh
          ? [none]
          : [
              { label: view.c.pick?.way === 'none' ? 'Close: not a conflict' : one ? 'Change the record' : 'Use this fix', key: 'a', icon: 'check', method: 'POST', api, body: { accept: true, ...all }, note: 'note', primary: true, result: n ? `all ${n} changes are made` : one ? 'the record changes' : 'the records change' },
              ...(n ? [] : [{ label: one ? 'Decline this change' : 'Decline the fix', key: 'd' as const, icon: 'chat' as const, method: 'POST' as const, api, body: {}, note: 'decline', needsNote: true, result: one ? 'a new change is drafted' : 'a new fix is drafted' }]),
              ...(view.c.pick?.way === 'none' ? [] : [none]),
            ];
      return { form: 'conflict', row, view, acts };
    }
    case 'approval': {
      const a = m.elsewhere?.rows.find((x) => `approval:${x.key}` === row.id);
      if (!a) throw new Error(`${row.id} no longer waits`);
      const acts = approvalActs(a);
      return { form: 'approval', row, approval: a, acts, elsewhere: acts.length < a.actions.length };
    }
    case 'gate': {
      const gate = (await waitingGates(ctx, p)).find((g) => gateId(g) === row.id);
      if (!gate) throw new Error(`${row.id} no longer waits`);
      return { form: 'gate', row, gate, acts: gateActs(gate) };
    }
    case 'mention': {
      const mention = mentions.find((x) => `mention:${x.commentId}` === row.id);
      if (!mention) throw new Error(`${row.id} no longer waits`);
      const api = mention.record ? `/api/v1/decisions/${encodeURIComponent(mention.record)}/comments` : `/api/v1/workspaces/${encodeURIComponent(mention.workspace)}/documents/${encodeURIComponent(mention.document ?? '')}/comments`;
      return { form: 'mention', row, mention, acts: [{ label: 'Reply', key: 'a', icon: 'enter', method: 'POST', api, body: { replyTo: mention.commentId }, note: 'text', needsNote: true, primary: true, result: 'posts in the thread' }] };
    }
    case 'unasked': {
      // News, never an ask: the item as it stands, and its page is the way back (ask-rules.ts).
      const f = await findItem(ctx, p, row.key);
      return { form: 'check', row, item: await x.facts(f, row.href), run: null, proof: [], ...(await x.ends(f, row.who)), acts: [] };
    }
    case 'review': {
      const review = row.plan?.review;
      if (!review) throw new Error(`${row.id} no longer waits`);
      const api = `/api/v1/plans/${encodeURIComponent(row.key)}/review`;
      // Comments left on the page go with a finish, so the act that sends them says so.
      const n = (await draftsOn(ctx.dbRead, p.userId, reviewLayer(decodeURIComponent(row.href.split('/')[2] ?? ''), row.key))).length;
      return {
        form: 'review', row, review,
        acts: [
          { label: 'Open the review', key: 'a', icon: 'enter', method: 'POST', api, body: {}, primary: true, href: row.href, result: 'see the pictures, and comment', outcome: { reach: 'nobody', before: 'Opens the sprint with a picture of each changed screen. The review waits in your Inbox until you finish it or skip it. No other work waits on it.', after: 'Opened.' } },
          { label: n ? `Send ${n} and finish` : 'Finish it', key: 'f', icon: 'check', method: 'POST', api, body: { act: 'finish' }, note: 'note', result: n ? 'each comment becomes work' : 'you looked, nothing to change', outcome: { reach: 'nobody', before: `Ends the review. ${n ? `Each of your ${n === 1 ? 'one comment' : `${n} comments`} becomes a piece of work, and nothing starts by itself` : 'What shipped stays as it is'}.`, after: `The review of ${review.plan} is finished.` } },
          { label: 'Skip it', key: 's', icon: 'close', method: 'POST', api, body: { act: 'skip' }, note: 'note', result: 'you did not look', outcome: { reach: 'nobody', before: `Ends the review and says nobody looked. ${n ? 'Your comments stay on the page, unsent.' : 'What shipped stays as it is.'}`, after: `You skipped the review of ${review.plan}.` } },
        ],
      };
    }
    case 'insight':
      return insightStage(ctx, p, row, x);
    default:
      return itemStage(ctx, p, row, m.waiting.why[row.key] ?? [], x);
  }
}

/** What a check card says to its reader: what it is. Nobody asked them anything, so it asks nothing (VAN-3188). */
const CHECK_SAYS: Partial<Record<DeskRow['form'], string>> = {
  orphan: 'It shipped, and nobody marked it done.',
  freed: 'What it waited on is done. It is free to start.',
  stopped: 'The agent stopped before it finished.',
  due: 'This is due soon.',
  unasked: 'The hub took this off your Inbox.',
};

/** A card's headline: the question it asks, where someone asked one or the kind names a move that waits on the reader; else what the card is. The hub makes up no question (VAN-3188). */
export function askOf(s: BareStage): string {
  switch (s.form) {
    case 'record':
      return recordAsk(s.case.title, s.row.what);
    case 'batch':
      return `${s.rows.length} records drafted together wait on you. Accept them?`;
    case 'conflict':
      return s.row.title;
    case 'question':
      // The asker's own title is the headline, so the reader knows what it is about before they read on.
      return titleOf(s.card) ?? (s.card.step ? 'This step is yours to do.' : 'Can you answer this?');
    case 'proposal':
      return 'Approve this roadmap change?';
    case 'insight':
      return 'Vantage noticed this.';
    case 'move':
      if (s.row.form === 'task') return 'This is yours to do.';
      if (!s.acts.some((a) => a.primary)) return 'This waits on you.';
      if (s.opening) return 'Do we take this on?';
      if (s.row.lane === 'approve') return 'Approve it?';
      return s.acts.length === 1 || !s.acts[1]?.primary ? `${s.acts[0]?.label ?? 'Move it'}?` : 'What happens next?';
    case 'approval':
      return 'Approve it?';
    case 'gate':
      return isRelease(s.gate) ? 'Approve the new version?' : 'Let it run?';
    case 'review':
      return s.row.title;
    case 'mention':
      return 'Can you reply?';
    case 'check':
      return CHECK_SAYS[s.row.form] ?? 'This needs a look.';
  }
}

/** The stage for a row of the reader's queue, with the question it asks. */
export async function stageOf(ctx: AppContext, p: Principal, row: DeskRow, m: Mine, mentions: readonly MentionItem[], depth: Depth = 'whole'): Promise<Stage> {
  const s = await bareStage(ctx, p, row, m, mentions, extrasOf(ctx, p, depth));
  return { ...s, ask: askOf(s) };
}
