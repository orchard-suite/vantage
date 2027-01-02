/**
 * The page of one tracked item as the app draws it (VAN-5017): the case file item-page.ts drew, laid out
 * as data. What it is part of, its header, its one card (item-acts.ts) with the moves the gate opens to the
 * reader, its live run, what the work is, its parts and links, its activity, and its properties in a side
 * column. Words a helper the browser cannot run would say come laid out here; keys in prose come as links
 * the hub rendered.
 */
import type { Starting } from '@vantage/layout';
import type { Stretch } from '@vantage/layout/folded-lane';
import { stateWords } from '../tracking/event-text.ts';
import type { StartOffer } from '../sprout/item-start.ts';
import type { ConversationState } from '../sprout/contract.ts';
import type { RunWaits } from '../sprout/run-waits.ts';
import { openOf, talkingSays } from './item-talking.ts';
import { listed } from '../tracking/plan-ready.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { choicesOf, untilText } from '../desk/snooze.ts';
import type { KeyLinks } from '@vantage/model';
import type { Card } from '../tracking/read.ts';
import { asksFields, asksNote, type MoveOption } from '../tracking/gate.ts';
import type { Filing } from '../tracking/came-words.ts';
import { codeModel, type CodeModel } from './item-code.ts';
import { calendarDay, dayText, whenText } from '../day.ts';
import { heroOf, type Hero } from './item-hero.ts';
import { backSays } from './item-back.ts';
import type { Look } from '../tracking/look.ts';
import { crossingOf, type Crossing } from './item-crossing.ts';
import { RUN_TEXT, type LinkGroup } from '../tracking/related.ts';
import type { FootingChanges } from '../tracking/footing-changes.ts';
import { proposalModel, workBody, type ProposalModel, type WorkBody } from './item-body.ts';
import type { FloorRun } from '../floor/read.ts';
import { waitWords } from '../floor/words.ts';
import { runResult, type ShownRound } from './run-result.ts';
import type { DelegationBox, RunsPanel } from './item-runs-data.ts';
import type { Prose } from './desk-stage-model.ts';
import { lineProse, lineView, type LineView } from './criteria-view.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { named } from './marks.ts';
import { nameOf } from './people.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { AGENT_LABELS, type InsightActs } from './insight-view.ts';
import { CONFIDENCE_LABELS } from '../tracking/goal-owner.ts';
import { CHART_NOTE, partsHref, type QuestionKind } from './item-tree.ts';
import type { ItemPageModel } from './item-page.ts';
import type { AskedGot } from '../review/contract.ts';
import { alignmentModel, type AlignmentModel } from './item-alignment.ts';
import type { StartAhead } from '../tracking/start.ts';
import { goalModel, type GoalModel } from './goal-model.ts';
import { itemNotesModel } from './item-notes.ts';
import type { NotesModel } from './notes-model.ts';
import { itemUrl } from './work-views.ts';
import { showcasePath } from '../tracking/showcase-rules.ts';
import { commitsSays, embedsFrom, filesSay, fileView, type FileView } from './item-files.ts';
import { forecastOf, type ItemForecast } from './item-forecast.ts';
import type { StartView } from './item-start.ts';
import type { RunSheet } from './item-run.ts';
import { goesOn, splitOf, type Split } from './item-epic.ts';
import type { EpicRoute } from './epic-graph.ts';
import { itemTeams, type ItemTeams } from './item-teams.ts';
import type { GoLead } from './item-go.ts'; import type { DraftPlan } from './item-put-off.ts';
import type { HeldUp } from '../tracking/held-up.ts';
import { kindSaid, sideOf, workerSays } from './item-side.ts'; import { isEpic, typeOf, type RowFact } from '../tracking/row-facts.ts';
import { agentShort, type AgentShown } from '../auth/agent-shown.ts';
import { trackOf, type TrackStep } from './item-track.ts';
import type { ItemLock } from './item-lock.ts'; import type { Takes } from './item-fields.ts';
import { oneCard, type OneCard } from './item-acts.ts'; import type { DeskFacts } from './item-desk.ts';
import type { Sited } from '../catalog/features.ts';
import type { CommentShown } from '../page-comments/contract.ts';

export interface KeyRef {
  readonly key: string;
  readonly url: string;
  readonly title: string;
}

/** One step of the chain above an item, with the state it stands in. */
export interface ChainStep extends KeyRef {
  readonly state: { readonly text: string; readonly cls: Card['class'] };
}

/** Its parent, with how many of its parts are done and what it waits on the reader to do (item-parent.ts). */
export interface ParentRef extends ChainStep {
  readonly parts?: { readonly done: number; readonly total: number };
  /** It has started, and nothing in it runs now. */
  readonly idle?: true;
  /** "answer its question": the parent's move is the reader's, and this is it. */
  readonly asks?: string;
  readonly question?: string;
}

/** A move open to the reader: its words in the state menu, its button, and whether it asks for a note. */
export interface MoveModel {
  readonly to: string;
  readonly label: string;
  readonly button: string;
  readonly note: 'none' | 'optional' | 'required';
  /** Its kind names fields for it: the page asks the hub what to fill in before it is made (VAN-3175). */
  readonly asks?: true;
  /** Where it leads: on along the track, back along it, or aside out of it (declined, a repeat, parked). */
  readonly way: 'on' | 'back' | 'aside';
  /** It starts the work by hand, for a reader whose agents can start it: the last choice, in the menu (VANW-2145). */
  readonly byHand?: true;
  /** It ends the work: it takes it to a done state. */
  readonly done?: true;
}

/** What one property says. */
export type PropValue =
  | { readonly kind: 'people'; readonly who: readonly string[]; readonly also?: readonly string[] }
  | { readonly kind: 'nobody' }
  | { readonly kind: 'agent'; readonly shown: AgentShown; readonly words: string }
  | { readonly kind: 'sprout'; readonly words: string }
  | { readonly kind: 'faces'; readonly who: readonly string[] }
  | { readonly kind: 'state'; readonly cls: Card['class']; readonly text: string; readonly since: string }
  | { readonly kind: 'text'; readonly text: string; readonly bad?: string }
  | { readonly kind: 'keyed'; readonly html: string }
  | { readonly kind: 'code'; readonly text: string; readonly before?: string }
  | { readonly kind: 'link'; readonly href: string; readonly text: string };

export interface Prop {
  readonly label: string;
  readonly value: PropValue;
}

export interface FrontRow {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly aside?: string;
  /** For an open question the reader may answer: the state its answer takes it to. */
  readonly answer?: string;
}

/** A count past what the page lists, and the read that lists the rest. */
export interface More {
  readonly n: number;
  readonly read: string;
}

/** The runs as the page draws them: each round with what it brought, and the question rendered from its Markdown. */
export type RunsShown = Omit<RunsPanel, 'rounds'> & { readonly rounds: readonly ShownRound[] };

export interface ItemModel {
  readonly key: string;
  readonly title: string;
  readonly cls: Card['class'];
  readonly api: string;
  /** Its own page, for its key chip. */
  readonly href?: string;
  readonly kind: string; /** What it is, at a glance: its type as the lists say it, how much it matters, and its size. */ readonly mark?: { readonly type: NonNullable<RowFact['type']>; readonly facts: readonly string[] };
  readonly flow?: { readonly href: string; readonly text: string };
  readonly plan?: string;
  readonly source?: { readonly said: string; readonly ticket: string; readonly url: string };
  /** The reader's own comment it was filed for (VAN-5068). */
  readonly from?: CommentShown;
  readonly partOf?: { readonly above: readonly ChainStep[]; readonly parent: ParentRef }; /** For a piece of work with no parts: where it sits among the rest of its epic and the product, which its card draws. */ readonly crossing?: Crossing;
  /** Who asked for it, when someone did. */
  readonly asker?: string;
  /** For a request, or an item someone else filed: how it came in, how its asker stands here, whose words it holds, and whether its owner has it to decide (VAN-5039). */ readonly filing?: Filing;
  /** For its asker, once the work it became shipped: their words, as HTML, beside what they got (VAN-3211). */
  readonly got?: AskedGot & { readonly words: string };
  /** The day it was filed, as a person says it. */
  readonly filed: string;
  /** Where it stands and the moves open to the reader; for a task that is the reader's, what its Done does (VAN-3139). */
  readonly state: { readonly text: string; readonly moves: readonly MoveModel[]; readonly ask?: string; /** The move that leads, by where it goes, when it is not the first move on: Done on a step that is the reader's. */ readonly lead?: string; /** Where the reader's move is, when it is on other items: the steps a started item waits on. */ readonly steps?: readonly KeyRef[]; /** Whether the one fold names the reader as who moves next (ORC-4026). */ readonly yours: boolean; /** Where it stands and who works it, in a sentence a person reads at a glance. */ readonly says: string };
  /** The day it came to the state it stands in, as a person says it. */
  readonly since: string;
  /** Who moved it to the state it stands in, when its history says. */
  readonly sinceBy?: string;
  /** An agent is on its way back to it, and no run holds it yet: whose answer brings it, if one does. */ readonly waking?: Card['waking']; /** Its agent comes back by itself once what it waits on ends. */ readonly back?: Card['back'];
  /** The agent that can pick a paused run of it up again. */ readonly resume?: string;
  /** Its asker's group, as its space names it (VAN-3155). */
  readonly lane?: string;
  /** A request whose asker's group is checked against the program before an accept (VAN-3155). */
  readonly weighs?: true;
  /** It is a request from someone who does not write its space, in its work type's inbox: the one place the card asks whether to do it (VAN-3214). */
  readonly incoming?: true;
  /** An open request as its desk meets it (item-desk.ts). */ readonly desk?: DeskFacts;
  /** Whose yes a request still waits for, in whole sentences. */
  readonly approval?: string;
  /** The person who moves it next, when that is not the reader, and whether their move is a check of the work. */
  readonly mover?: { readonly name: string; readonly checks: boolean };
  /** Its design, where its step is to shape one (VAN-5043): whether it has what its approval needs, what it lacks, who wrote it, and the state its approval takes it to. */
  readonly shape?: { readonly ready: boolean; readonly missing: string; readonly by?: string; readonly to: string };
  /** Its work type is a task: one act, started and done. */
  readonly task?: true;
  /** The step's Sprout button (VAN-5043), and whether it leads: it does while the plan lacks what its approval needs. */
  readonly sprout?: { readonly button: string; readonly lead: boolean; /** The reader's own conversation on the item now (VAN-5085), on this step or working it: the button opens it. */ readonly open?: { readonly id: string; readonly state: ConversationState; readonly works: 'step' | 'start'; /** When its last turn ended. */ readonly ended?: string; /** The newest answer to what it asked: the reader's pick, and whether it heard. */ readonly answered?: { readonly pick?: string; readonly heard: boolean }; /** Its next turn waits for a free place. */ readonly line?: true } };
  /** What the reader's own run of it holds for them in its conversation: each act that waits for their Send, and what it stopped to ask (ORC-0069). */ readonly waits?: RunWaits;
  /** A ready plan's writer, by address, for Send back: a note that tells them what to change. */
  readonly sendBack?: string;
  /** The road it is on: its work type's states that lead to done, in order, with none marked now when it stands aside of them (parked); absent when the type has one state. */
  readonly track?: readonly TrackStep[];
  /** How it stands in its look, for its card to say: certified, building, paused, on someone's word, or dropped; none for a planned item. */
  readonly hero?: Hero;
  /** The work that carries it, for a request (VAN-3211). */ readonly behind?: Card['behind'];
  readonly owner: string | null;
  /** Who works on it now. */
  readonly holders: readonly string[];
  readonly horizon?: string;
  readonly size?: string;
  /** Where it sits in the product (VAN-3211): the features and the domain it names, by name, and whether the reader may change them; absent where its kind names none. */
  readonly place?: { readonly sited?: Sited; readonly edit: boolean };
  /** Its kind's choice labels the reader may set from the page, each with its value now. */
  readonly choices: readonly { readonly name: string; readonly title: string; readonly value?: string; readonly options: readonly string[]; /** What a field a request's type asks takes, where it offers no choices. */ readonly takes?: Takes; readonly several?: boolean; readonly hints?: Readonly<Record<string, string>> }[];
  /** For a request that needs a look: what its type asks that is still blank. */ readonly look?: NonNullable<Card['look']>; /** Its tags (VAN-3219): those it holds, its space's list with when each applies, and whether the reader may set them. */ readonly tags: { readonly held: readonly string[]; readonly options: readonly { readonly name: string; readonly hint: string }[]; readonly edit: boolean };
  /** The day it starts and the day it is due (VAN-3140), and whether the reader may set them. */
  readonly days: { readonly start?: string; readonly due?: string; readonly edit: boolean };
  /** Whether the reader may name its owner (`PUT /items` with `owner`) and who works on it (`POST /items/<key>/hold` with `person`) from the page (VANW-913). */
  readonly assign?: { readonly owner: boolean; readonly hold: boolean };
  /** An agent's run holds it, so the reader moves nothing on it now; `approves` when its design waits on their yes after. */
  readonly fenced?: { readonly approves: boolean };
  /** Who an agent's live claim is for, when the reader may stop its run. */
  readonly stops?: string;
  /** Start: every place a run of it may go, the one a press takes, and why there is none (ORC-0077 point 10). */
  readonly start?: StartOffer;
  /** A builder takes this work, and the reader may start one on it (VAN-3211). */
  readonly builds?: true;
  /** What to know before the reader starts it, and each way to start it: its card says it before a press (VAN-5084). */
  readonly ahead?: StartAhead;
  /** An agent of the hub's works on it now, so the reader changes and starts nothing here until it ends (tracking/lock.ts). */
  readonly locked?: ItemLock;
  /** Its one card: where it stands, what is in its way, and every act the reader has (item-acts.ts). The page draws this at its top and nothing else. */
  readonly card: OneCard;
  readonly author: boolean;
  readonly held: boolean;
  readonly watching: boolean;
  /** For an open item: the snooze choices of its workspace, and when it comes back if the reader snoozed it (VAN-3141). */
  readonly snooze?: { readonly choices: readonly string[]; readonly until?: string; readonly auto?: boolean; readonly follows?: string };
  /** Its Done when lines not yet met, and a move to done with no note, for the reader's move. */
  readonly move: { readonly open: readonly Prose[]; readonly done?: string };
  readonly agents?: { readonly runs: RunsShown; readonly floor?: FloorRun; readonly stretches?: readonly Stretch[] };
  readonly reader: string;
  readonly me?: string;
  readonly stale?: FootingChanges;
  /** Where its proof only shows (VAN-3170): how far its code got, beside its own state, and what that says of it. */
  readonly code?: CodeModel;
  /** Delivery that failed on a stage's evidence and sent it back (VAN-3064), until newer evidence for that stage succeeds. */
  readonly failed?: { readonly stage: string; readonly what: string; readonly link?: string; readonly at: string };
  /** How it was weighed against its program's lines (VAN-3151): the verdict in a line, the line it goes against, and the brief. */
  readonly alignment?: AlignmentModel;
  readonly standing?: { readonly rows: readonly { readonly text: string; readonly repo: string; readonly full: string; readonly sha: string; readonly at: string }[]; readonly barred: readonly { readonly labels: readonly string[]; readonly why: string }[] };
  readonly proposal?: ProposalModel;
  readonly body?: { readonly kind: 'insight'; readonly lead?: Prose; readonly rest?: Prose; readonly acts?: InsightActs } | WorkBody;
  readonly goal?: GoalModel;
  readonly criteria?: { readonly words: string; /** A builder takes its kind: a line is met by a commit first, any other item's by a note. */ readonly code?: true; readonly rows: readonly LineView[] };
  readonly parts?: { readonly total: number; readonly done: number; readonly rows: readonly { readonly key: string; readonly url: string; readonly title: string; readonly cls: Card['class']; readonly look: Look; readonly state: string; readonly owner: string | null; readonly holder?: string; readonly when?: string; readonly setsDate: boolean; readonly away?: string }[]; readonly sealed: readonly { readonly cls: Card['class']; readonly state: string }[]; readonly more?: More; readonly hidden: number; readonly add?: string };
  /** Shape this: the batch that hands it to the owner's agents to chart. */
  readonly chart?: Readonly<Record<string, unknown>>;
  /** Handed to the owner's agents to chart, and waiting for one to take it. */
  readonly charting?: true;
  /** Its owner may say what is wrong with it now that it shipped (VAN-3135). */
  readonly feedback?: true;
  readonly stamp?: { readonly starter: boolean; readonly open: string };
  /** The buttons its kind's rules put on it (VAN-3176): each runs that rule on this item. */
  readonly presses?: readonly { readonly id: string; readonly words: string; readonly name: string }[];
  /** Find proof: the route that reads the reader's mail and Teams for a message that proves the item (VAN-3207). */
  readonly findProof?: string;
  /** Whether a person asked for a showcase of it, and whether the reader may. */
  readonly showcaseAsk?: NonNullable<ItemPageModel['showcaseAsk']>;
  /** The teams that work on its parts, each with its share, its spend, and its pace (VAN-3050). */ readonly teams?: ItemTeams;
  /** An epic: work made of smaller parts, with no item above it. Its page says so by its title and its card. */
  readonly epic?: true;
  /** Where it fits in the plan: the epics before it and after it (VAN-3181). */
  readonly route?: EpicRoute;
  /** Its run sheet, when it has open parts (VAN-3181). */
  readonly run?: RunSheet;
  /** Its parts, grouped by what can happen to each now (item-epic.ts). */
  readonly split?: Split;
  /** The go that holds it, its own or one on an item above it, which the page leads with (VAN-3211). */
  readonly go?: GoLead;
  /** Where its own start stands before a builder has it: opening, waiting for its machine, or failed, with why. */
  readonly starting?: Starting;
  /** The plan it is in that nobody has run. */
  readonly draftPlan?: DraftPlan;
  readonly heldUp?: HeldUp;
  readonly steps?: { readonly copies: number; readonly rows: readonly { readonly key: string; readonly href: string; readonly title: string; readonly words: string }[]; readonly hidden: number };
  readonly frontier?: { readonly groups: readonly { readonly title: string; readonly rows: readonly FrontRow[] }[]; readonly more?: More; readonly hidden: number };
  readonly question?: QuestionKind;
  readonly links?: { readonly groups: readonly LinkGroup[]; readonly hidden: number };
  /** What a fold says while it is shut (VAN-5084): where its commits went, and what its files are. */
  readonly folds: { readonly commits?: string; readonly files?: string };
  /** When it should be done, in a few words, or when it ended: the side column's fact. */
  readonly when: { readonly label: string; readonly text: string };
  /** What proves it done, for work that ended. */
  readonly proof?: Prose;
  /** Each file, how it opens in place when it does, and for the reader who may remove it, the address its remove control sends DELETE to. */
  readonly files: readonly FileView[];
  /** Its notes by where they stand, its agents' turns, and its history. */
  readonly notes: NotesModel;
  /** When it should be done, leading the page (item-forecast.ts). */
  readonly forecast?: ItemForecast;
  /** Whether it can start, and what stops it, in the order to clear them (item-start.ts). */
  readonly blockers?: StartView;
  /** Work it waits on that was set aside, such as a declined item: the card says so, and its forecast waits. */
  readonly dropped?: readonly { readonly key: string; readonly url?: string; readonly title?: string; readonly state: string; readonly since?: string }[];
  readonly side: { readonly who: readonly Prop[]; readonly plan: readonly Prop[]; readonly whence: readonly Prop[]; readonly delegation?: DelegationBox };
}

const KIND_TEXT = { release: 'Released in', branch: 'On branch', deployed: 'Deployed to', tested: 'Tests passed in', landed: 'Landed' } as const;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);
const days = (n: number): string => `${n} day${n === 1 ? '' : 's'}`;

/** The runs as the page draws them: each round with what it brought; the question goes to the chat's question card as it was asked (VAN-3142). */
function runsShown(r: RunsPanel, m: ItemPageModel): RunsShown {
  // Newest first by when the hub last heard from each: a round that still reports leads one started after it and gone quiet.
  const heard = (x: RunsPanel['rounds'][number]): string => [x.at, x.end?.at, x.acted?.at, x.steps[x.steps.length - 1]?.at].filter((t): t is string => !!t).sort().pop() ?? x.at;
  const rounds = [...r.rounds].sort((a, b) => heard(b).localeCompare(heard(a)));
  return { ...r, rounds: rounds.map((x) => ({ ...x, result: runResult(x, m.files, m.keys, m.card.key) })) };
}

/**
 * Where it stands and who works it, in plain words: its state and since
 * when, then the run that works it now, the run it waits to resume, the
 * people on it, or that nobody is. Every fact is one the card keeps.
 */
export function standsOf(c: Card, me?: string, starts = false, filedBy?: string, halts?: string): string {
  const day = dayText(filedBy ? c.filed : c.since);
  const on = day in AT_DAY ? day : `on ${day}`;
  // Where it was filed, nothing has moved it: who filed it and when says more than its state's name.
  const head = filedBy ? `Filed by ${filedBy === me ? 'you' : filedBy} ${on}.` : c.class === 'done' ? `${cap(c.stateText)} ${on}.` : `${cap(c.stateText)} since ${day}.`;
  const people = c.holders.map((h) => (h === me ? 'you' : h));
  const by = c.working && workerSays(c.working, me);
  // Sprout working it says so: its claim alone would name only its person. A Start run that rests says so only when no one else works it.
  const who = c.talking?.[0]?.works === 'start' && (!c.working || c.talking[0].state === 'working' || c.talking[0].state === 'waiting')
    ? talkingSays(c.talking, me)
    : c.working
    ? named(`${by} ${halts ?? 'works on it now'}.`)
    : c.talking
      ? talkingSays(c.talking, me)
    : c.waking ? 'Its agent is picking it up.' : c.back ? backSays(c.back) : c.resume
      ? `Paused: ${agentShort(c.resume.shown)} can pick it up again until ${whenText(c.resume.until)}.`
      : people.length
        ? named(`${cap(list(people))} ${people.length > 1 || people[0] === 'you' ? 'are' : 'is'} on it.`)
        : starts
          ? 'No agent is working on it, and none starts by itself.'
          : c.class === 'not-started'
            ? 'Nobody has started it.'
            : c.class === 'in-progress'
              ? 'Nobody works on it now.'
              : '';
  return who ? `${head} ${who}` : head;
}

/** The agent on it stopped and waits on a person: whom, and since when. */
const haltsOf = (m: Pick<ItemPageModel, 'agents' | 'reader'>): string | undefined => (m.agents?.floor ? waitWords(m.agents.floor, m.reader) : undefined);

/** The button that continues the reader's conversation on an item with no step of Sprout's. */
const CONTINUE = 'Continue in Sprout';

/** The reader's own agents hold the next move and none works it: nothing moves until the reader starts one. */
const startsIt = (m: ItemPageModel): boolean => m.card.moving?.kind === 'queue' && m.card.moving.who === `agents:${m.reader}` && !m.card.working && !m.card.resume && !m.card.holders.length && (!!m.step || !!m.start);

/** Whether the next press is the reader's (ORC-4026): the move is theirs, it is their own agents' and they start them, or a step before its start is theirs. */
const yoursOf = (m: ItemPageModel): boolean => (m.card.moving?.kind === 'person' && m.card.moving.who === m.reader) || startsIt(m) || !!m.blockers?.steps.some((s) => s.yours);

/** The work an open item waits on that was set aside: it cannot be built as written. A run that did not finish only ends the wait. */
function droppedOf(c: Card): NonNullable<ItemModel['dropped']> {
  if (c.class === 'done' || c.class === 'parked') return [];
  const waits = c.related.links.find((g) => g.label === 'Waits on')?.targets ?? [];
  return waits.filter((t) => t.state?.cls === 'parked' && t.text !== RUN_TEXT).map((t) => ({ key: t.text, ...(t.url ? { url: t.url } : {}), ...(t.title ? { title: t.title } : {}), state: t.state!.text.toLowerCase(), ...(t.state!.since ? { since: dayText(t.state!.since) } : {}) }));
}

/** The near days a sentence says bare: "since today", not "since on today". */
const AT_DAY: Readonly<Record<string, true>> = { today: true, yesterday: true, tomorrow: true };

/** Whether agents can work it for the reader: it is handed to agents, or the reader may start a run of it. */
const agentsCan = (m: ItemPageModel): boolean => !!m.card.delegated || !!m.builds || !!m.start?.default || !!m.start?.picks.length;

/**
 * The moves open to the reader, each with where it leads: an insight with
 * its own acts leaves dismissing to them. A move that takes work not yet
 * started into work under way starts it by hand; where agents can start
 * it, that is the last choice (VANW-2145).
 */
function movesOf(m: ItemPageModel): MoveModel[] {
  const at = (id: string): number => m.lifecycle.states.findIndex((s) => s.id === id);
  const way = (to: string): MoveModel['way'] => (m.lifecycle.states[at(to)]?.class === 'parked' ? 'aside' : at(to) < at(m.lifecycle.at) ? 'back' : 'on');
  const starts = (to: string): boolean => m.card.class === 'not-started' && m.lifecycle.states[at(to)]?.class === 'in-progress' && !m.task && agentsCan(m);
  return m.moves
    .filter((o: MoveOption) => !(m.insight?.acts && o.to === 'dismissed'))
    .map((o) => ({ to: o.to, label: `${cap(o.label)}, to ${o.toText}`, button: cap(o.label), note: asksNote(o.needs) ? (o.needs.includes('note') ? 'required' : 'optional') : 'none', ...(asksFields(o) ? { asks: true as const } : {}), way: way(o.to), ...(way(o.to) === 'on' && starts(o.to) ? { byHand: true as const } : {}), ...(m.lifecycle.states[at(o.to)]?.class === 'done' ? { done: true as const } : {}) }));
}

/**
 * A task that is the reader's to do and not started (VAN-3139): the card
 * says it is theirs, that Done ends it, and what Done frees. A task is an
 * act, so it never asks whether to take it on.
 */
function myStep(m: ItemPageModel): { readonly ask: string; readonly lead: string } | undefined {
  const c = m.card;
  if (!m.task || !m.doneTo || c.class !== 'not-started' || c.moving?.kind !== 'person' || c.moving.who !== m.reader) return undefined;
  const frees = (c.related.links.find((g) => g.label === 'Frees')?.targets ?? []).filter((t) => t.state?.cls !== 'done' && t.state?.cls !== 'parked').map((t) => (t.title ? `${t.text}, ${t.title.replace(/[.\s]+$/, '')}` : t.text));
  return { ask: frees.length ? `This step is yours. Do it, then press Done. That frees ${listed(frees)}.` : 'This is yours to do. Press Done when it is done.', lead: m.doneTo };
}

/**
 * The design of an item whose step is to shape one (VAN-5043): whether it
 * has what its approval needs and what it lacks, for its card to say, and
 * its writer, for Send back, when the reader approves a ready one.
 */
function shapeOf(m: ItemPageModel, all: readonly MoveModel[]): { readonly shape?: NonNullable<ItemModel['shape']>; readonly sendBack?: string } {
  const plan = m.card.plan;
  if (!plan) return {};
  const approves = plan.ready && all.some((o) => o.to === plan.to);
  return { shape: { ready: plan.ready, missing: listed(plan.missing), ...(plan.by ? { by: plan.by } : {}), to: plan.to }, ...(approves && plan.writer && plan.writer !== m.me ? { sendBack: plan.writer } : {}) };
}

/** What a link group is called on the page: a person says an item is blocked by another (VAN-5084). */
const GROUP_TEXT: Readonly<Record<string, string>> = { 'Waits on': 'Blocked by' };

/** When it should be done, or when it ended, in the few words the side column has room for. */
function whenOf(c: Card, m: ItemPageModel, forecast: ItemForecast | undefined, dropped: boolean, starts: boolean): ItemModel['when'] {
  if (c.class === 'done' || c.class === 'parked') return { label: cap(c.stateText), text: cap(dayText(c.since)) };
  const waits = m.agents?.runs.question ? (m.agents.runs.question.step ? 'No date while it waits on your step' : 'No date while it waits on your answer') : m.approval ? 'No date while it waits for approval' : dropped ? 'No date while what it waits on is set aside' : m.blockers?.steps.length && c.class === 'not-started' && !starts ? 'No date while it is blocked' : undefined;
  return { label: 'Done by', text: waits ?? forecast?.head ?? 'No date yet' };
}

const stepOf = (x: ItemPageModel['card']['related']['chain'][number]): ChainStep => ({ key: x.key, url: x.url, title: x.title, state: { text: cap(x.state.text), cls: x.state.cls } });

/** The page of one item, laid out for the app. */
export function itemModel(ws: AccessibleWorkspace | undefined, m: ItemPageModel): ItemModel {
  const c = m.card;
  const api = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const r = c.related;
  const edits = m.author && !c.mirrored && !m.locked;
  const parent = r.chain[r.chain.length - 1];
  const home = (k: string): string => itemUrl(r.workspace, k);
  const flow = m.flowUrl ? { href: m.flowUrl, text: 'How it flows' } : m.lifecycleUrl ? { href: m.lifecycleUrl, text: 'How it moves' } : undefined;
  const label = (k: string): string | undefined => (typeof c.labels[k] === 'string' ? (c.labels[k] as string) : undefined);
  const horizon = c.inPlan?.horizon;
  const size = label('size'), type = typeOf(c.labels['type'], c.kindName, m.root ?? null, isEpic(r, m.root ?? null));
  const goal = c.goal ? goalModel(c.key, c.goal, { history: [], attestations: [], attests: false, ...m.goalPage, author: m.author }, r.workspace, c.title) : undefined;
  // A goal lists its children in its own section; its Parts keep only the way to add one.
  const shownParts = c.goal ? [] : r.parts;
  const partsTotal = c.goal ? 0 : r.partsTotal;
  const partsHidden = c.goal ? 0 : r.partsHidden;
  const sealed = c.goal ? [] : r.partsSealed;
  const add = m.author && m.partKinds.length ? `Add a part by its key, like ${m.partKinds[0]!}-12` : undefined;
  const f = m.frontier;
  const question = m.author ? m.questionKind : undefined;
  const talk = m.insight ? { ...m.talk, entries: m.talk.entries.map((e) => ({ ...e, changes: e.changes.filter((x) => !AGENT_LABELS.has(x.field.toLowerCase())) })) } : m.talk;
  const moves = movesOf(m);
  const shaped = shapeOf(m, moves);
  const proposal = c.proposal ? proposalModel(c.key, c.proposal, !!m.accepts && c.proposal.cards.length > 0, m.keys) : undefined;
  const ask = myStep(m)?.ask;
  // The reader approves it when a move open to them takes it to a done state.
  const approves = m.moves.some((o) => m.lifecycle.states.find((x) => x.id === o.to)?.class === 'done');
  const forecast = forecastOf(c, m.keys, approves), teams = itemTeams(c, m.sharers);
  const heroed = c.goal || m.insight ? undefined : heroOf(c, m.evidence ?? [], { total: partsTotal, done: c.goal ? 0 : r.partsDone }, m.me, { findsProof: !!m.findsProof, request: m.root === 'request' });
  // The move that brought it to the state it stands in: who made it, and the note it carried.
  const came = m.talk.entries.findLast((e) => e.changes.some((x) => x.field === 'State' && x.to === c.state));
  // Dropped work says why, in the words of the note its drop carried.
  const why = heroed?.look === 'dropped' ? came?.text : undefined;
  const hero = heroed && why && why.length <= 140 && !why.includes('\n') ? { ...heroed, line: `${heroed.line} \u201c${why}\u201d` } : heroed;
  // Moves barred for one reason share one line: approve and send back are usually barred together.
  const byWhy = new Map<string, string[]>();
  for (const b of m.barred ?? []) byWhy.set(b.why, [...(byWhy.get(b.why) ?? []), b.label]);
  const starts = !!m.builds && !c.proposal && !m.locked;
  const split = m.plan ? splitOf({ card: c, parts: m.plan.parts, schedule: m.plan.schedule, steps: m.blockers?.steps ?? [], me: m.me, starts, asks: !!m.ahead?.ask, whole: !!parent && (c.holders.length > 0 || (!!m.go && !m.go.paused && !m.go.asks)) }) : undefined;
  const facts: Omit<ItemModel, 'card'> = {
    key: c.key,
    title: c.title,
    cls: c.class,
    api,
    ...(ws ? { href: itemUrl(ws.slug, c.key) } : {}),
    kind: kindSaid(c), mark: { type, facts: [...(label('priority') ? [`${cap(label('priority')!)} priority`] : []), ...(size ? [`Size ${size}`] : [])] },
    ...(flow ? { flow } : {}),
    ...(ws && r.partsTotal ? { plan: partsHref(ws.slug, c.key) } : {}),
    ...(c.source ? { source: { said: `${c.source.live ? 'Mirrored from' : 'Came from'} ${trackerName(c.source.tracker)} ${c.source.ticket}`, ticket: c.source.ticket, url: c.source.url } } : {}),
    ...(parent ? { partOf: { above: r.chain.slice(0, -1).map(stepOf), parent: { ...stepOf(parent), ...(m.parent?.parts.total ? { parts: m.parent.parts } : {}), ...(m.parent?.idle ? { idle: true as const } : {}), ...(m.parent?.asks ? { asks: m.parent.asks } : {}), ...(m.parent?.question ? { question: m.parent.question } : {}) } } } : {}),
    ...(m.features ? { crossing: crossingOf(c, type.text, { features: m.features, parent: m.parent, yours: new Set(m.blockers?.steps.flatMap((x) => (x.yours && x.about ? [x.about] : []))) }) } : {}),
    ...(c.asker ? { asker: c.asker, ...(c.filing ? { filing: c.filing } : {}) } : {}),
    ...(m.from ? { from: m.from } : {}),
    ...(m.got ? { got: { ...m.got, words: workBody(c.key, m.body, m.keys, m.files).lead?.html ?? `<p>${keyedHtml(c.title, m.keys)}</p>` } } : {}),
    filed: dayText(c.filed),
    since: dayText(c.since),
    ...(came && came.by === 'person' ? { sinceBy: came.who } : {}),
    ...(c.resume ? { resume: agentShort(c.resume.shown) } : {}), ...(c.waking && !m.incoming && !shaped.shape ? { waking: c.waking } : {}), ...(c.back && !m.incoming && !shaped.shape ? { back: c.back } : {}),
    ...(m.incoming ? { incoming: true as const } : {}), ...(m.approval ? { approval: m.approval } : {}), ...(m.desk ? { desk: m.desk } : {}), ...(m.weighs ? { weighs: true as const } : {}),
    ...(c.lane ? { lane: c.lane } : {}),
    ...(m.mover ? { mover: m.mover } : {}),
    ...(shaped.shape ? { shape: shaped.shape } : {}),
    ...(m.task ? { task: true as const } : {}),
    state: { text: cap(c.stateText), moves, ...(ask ? { ask } : {}), ...(myStep(m) ? { lead: myStep(m)!.lead } : {}), ...(m.yourSteps?.length ? { steps: m.yourSteps } : {}), yours: yoursOf(m), says: standsOf(c, m.me, startsIt(m), m.lifecycle.states[0]?.id === c.state ? (c.asker ?? undefined) : undefined, haltsOf(m)) },
    ...(droppedOf(c).length ? { dropped: droppedOf(c) } : {}),
    ...(m.step ? { sprout: { button: m.step.button, lead: shaped.shape?.ready === false || !moves.some((o) => o.way === 'on'), ...openOf(c, m.reader) } } : openOf(c, m.reader).open ? { sprout: { button: CONTINUE, lead: false, ...openOf(c, m.reader) } } : {}),
    ...(m.waits ? { waits: m.waits } : {}),
    ...(shaped.sendBack ? { sendBack: shaped.sendBack } : {}),
    ...(trackOf(m.lifecycle) ? { track: trackOf(m.lifecycle)! } : {}),
    ...(hero ? { hero } : {}), ...(c.behind ? { behind: c.behind } : {}),
    owner: c.owner,
    holders: c.holders,
    ...(horizon ? { horizon } : {}),
    ...(size ? { size } : {}),
    // A goal's confidence is its owner's word, said in its Goal section; a field cannot set it.
    ...(m.placed ? { place: { ...(c.sited ? { sited: c.sited } : {}), edit: m.placed.edit && !m.locked } } : {}),
    choices: (m.locked ? [] : m.choices ?? []).filter((l) => !(c.goal && (CONFIDENCE_LABELS as readonly string[]).includes(l.name))).map((l) => ({ name: l.name, title: l.title, options: l.choices, ...(l.takes ? { takes: l.takes } : {}), ...(l.several ? { several: true } : {}), ...(l.hints ? { hints: l.hints } : {}), ...(c.labels[l.name] === undefined ? {} : { value: String(c.labels[l.name]) }) })),
    ...(c.look ? { look: c.look } : {}), tags: { held: c.tags, options: m.tags ?? [], edit: !!m.choices && !m.locked },
    days: { ...(label('start') ? { start: label('start')! } : {}), ...(label('due') ? { due: label('due')! } : {}), edit: edits },
    assign: { owner: edits, hold: edits && c.class !== 'done' },
    ...(m.fenced ? { fenced: m.fenced } : {}),
    ...(m.stops ? { stops: m.stops } : {}),
    ...(m.blockers ? { blockers: m.blockers } : {}),
    // Nobody works a proposal: its owner answers it, so no run starts from it.
    ...(m.start && !c.proposal ? { start: m.start } : {}),
    ...(m.builds && !c.proposal ? { builds: true as const, ...(m.ahead && !m.locked ? { ahead: m.ahead } : {}) } : {}),
    ...(m.locked ? { locked: m.locked } : {}),
    author: m.author,
    held: m.held,
    watching: m.watching,
    ...(c.class === 'done' || c.class === 'parked' ? {} : { snooze: { choices: choicesOf(ws?.settings).map((x) => x.label), ...(m.snoozed?.until ? { until: untilText(m.snoozed.until), ...(m.snoozed.auto ? { auto: true } : {}) } : {}), ...(m.snoozed?.follows ? { follows: `${m.snoozed.follows.key} ${m.snoozed.follows.title}` } : {}) } }),
    move: { open: (c.criteria ?? []).filter((x) => !x.tick).map((x) => lineProse(x.md ?? x.text, m.keys)), ...(m.doneTo ? { done: m.doneTo } : {}) },
    ...(m.agents ? { agents: { runs: runsShown(m.agents.runs, m), ...(m.agents.floor ? { floor: m.agents.floor } : {}), ...(m.agents.stretches ? { stretches: m.agents.stretches } : {}) } } : {}),
    reader: m.reader ?? '',
    ...(m.me ? { me: m.me } : {}),
    ...(m.changed ? { stale: m.changed } : {}),
    ...(c.code ? { code: codeModel(c.code) } : {}),
    ...(c.failed ? { failed: { stage: stateWords(c.failed.stage), what: c.failed.what, ...(c.failed.link ? { link: c.failed.link } : {}), at: c.failed.at } } : {}),
    ...(m.alignment ? { alignment: alignmentModel(c.key, m.alignment, m.keys) } : {}),
    ...(m.evidence?.length || m.barred?.length
      ? { standing: { rows: (m.evidence ?? []).map((x) => ({ text: `${KIND_TEXT[x.kind]} ${x.name}`.trimEnd(), repo: x.repository.split('/').slice(-2).join('/'), full: `${x.repository}@${x.sha}`, sha: x.sha.slice(0, 8), at: x.at })), barred: [...byWhy].map(([why, labels]) => ({ labels, why })) } }
      : {}),
    ...(proposal ? { proposal } : {}),
    ...(m.insight
      ? { body: { kind: 'insight' as const, ...(m.insight.lead ? { lead: { html: keyedHtml(m.insight.lead, m.keys) } } : {}), ...(m.insight.rest ? { rest: { html: bodyHtml(`${c.key}-b`, m.insight.rest, m.keys, embedsFrom(c.key, m.files)) } } : {}), ...(m.insight.acts ? { acts: m.insight.acts } : {}) } }
      : c.hasBody ? { body: workBody(c.key, m.body, m.keys, m.files) } : {}),
    ...(goal ? { goal } : {}),
    ...(c.criteria?.length ? { criteria: { ...(m.code ? { code: true as const } : {}), words: c.criteria.every((x) => x.tick) ? `all ${c.criteria.length} met` : `${c.criteria.filter((x) => x.tick).length} of ${c.criteria.length} met`, rows: c.criteria.map((x) => lineView(c.key, x, m.keys)) } } : {}),
    ...(partsTotal || partsHidden || sealed.length || add
      ? {
          parts: {
            total: partsTotal,
            done: c.goal ? 0 : r.partsDone,
            rows: shownParts.map((x) => ({ key: x.key, url: x.url, title: x.title, cls: x.class, look: x.look, state: x.stateText, owner: x.owner, ...(x.holder ? { holder: x.holder } : {}), ...(x.forecast && x.class !== 'done' ? { when: `By ${calendarDay(x.forecast.p85)}` } : {}), setsDate: !!x.setsDate, ...(x.workspace !== r.workspace ? { away: x.workspace } : {}) })),
            ...(partsTotal > shownParts.length ? { more: { n: partsTotal - shownParts.length, read: `vantage_read ${c.key}#parts` } } : {}),
            sealed: sealed.map((x) => ({ cls: x.class, state: x.stateText })),
            hidden: partsHidden,
            ...(add ? { add } : {}),
          },
        }
      : {}),
    ...(teams ? { teams } : {}), ...(m.charting ? { charting: true as const } : {}),
    ...(m.feedback ? { feedback: true as const } : {}),
    ...(m.chart !== undefined ? { chart: { actions: [{ verb: 'put', item: c.key, delegate: true, key: `chart-${c.key}-${m.chart}-d` }, { verb: 'note', item: c.key, text: CHART_NOTE, to: 'next', key: `chart-${c.key}-${m.chart}-n` }] } } : {}),
    ...(m.findsProof ? { findProof: `/api/v1/day/proof?item=${encodeURIComponent(c.key)}` } : {}),
    ...(m.showcaseAsk ? { showcaseAsk: m.showcaseAsk } : {}), ...(m.presses?.length ? { presses: m.presses } : {}),
    ...(m.stamp ? { stamp: { starter: m.stamp.starter, open: `/w/${encodeURIComponent(r.workspace)}/work/` } } : {}),
    ...(isEpic(r, m.root ?? null) ? { epic: true as const } : {}), ...(m.route ? { route: m.route } : {}),
    ...(m.run ? { run: m.run } : {}), ...(split ? { split } : {}),
    ...(m.go ? { go: m.go.move === 'run' && haltsOf(m) ? { ...m.go, says: `Its agent ${haltsOf(m)}.` } : m.go } : {}),
    ...(m.starting ? { starting: m.starting } : {}),
    ...(m.draftPlan ? { draftPlan: m.draftPlan } : {}), ...(m.heldUp ? { heldUp: m.heldUp } : {}),
    ...(m.steps?.copies
      ? { steps: { copies: m.steps.copies, rows: m.steps.rows.map((s) => ({ key: s.key, href: home(s.key), title: s.title, words: s.cycle ? `${s.runs} run${s.runs === 1 ? '' : 's'}, half within ${days(s.cycle.p50)}, most within ${days(s.cycle.p85)}` : 'no finished run yet' })), hidden: m.steps.hidden } }
      : {}),
    ...(f && (f.now.length || f.waits.length || f.fog.length)
      ? {
          frontier: {
            groups: [
              { title: 'Can be worked now', rows: f.now.map((x) => ({ key: x.row.key, href: itemUrl(x.row.workspace, x.row.key), title: x.row.title, ...(x.frees ? { aside: `frees ${x.frees}` } : {}), ...(question?.answer && x.row.kind === question.address && x.row.state === question.answer.from ? { answer: question.answer.to } : {}) })) },
              { title: 'Waits', rows: f.waits.map((x) => ({ key: x.row.key, href: itemUrl(x.row.workspace, x.row.key), title: x.row.title, aside: `on ${x.on.join(', ')}` })) },
              { title: 'Not shaped yet', rows: f.fog.map((x) => ({ key: x.row.key, href: itemUrl(x.row.workspace, x.row.key), title: x.row.title, aside: x.row.state })) },
            ].filter((g) => g.rows.length),
            ...(f.more ? { more: { n: f.more, read: `vantage_read ${f.key}#frontier` } } : {}),
            hidden: f.hidden,
          },
        }
      : {}),
    ...(question ? { question } : {}),
    ...(r.links.length || r.linksHidden ? { links: { groups: r.links.map((g) => ({ ...g, label: GROUP_TEXT[g.label] ?? g.label })), hidden: r.linksHidden } } : {}),
    folds: {
      ...(commitsSays(m.evidence ?? []) ? { commits: commitsSays(m.evidence ?? [])! } : {}),
      ...(filesSay(m.files, m.showcaseFile) !== undefined ? { files: filesSay(m.files, m.showcaseFile)! } : {}),
    },
    when: whenOf(c, m, forecast, droppedOf(c).length > 0, !!split && goesOn(split)),
    ...(c.proof && (c.class === 'done' || c.class === 'parked') ? { proof: { html: keyedHtml(c.proof, m.keys) } } : {}),
    // Its showcase opens on its own page inside Vantage; every other file opens in place when a browser can draw it, and downloads when not.
    files: m.files.map((x) => fileView(c.key, x, x.id === m.showcaseFile ? showcasePath(r.workspace, c.key) : undefined)),
    notes: itemNotesModel(talk, `/api/v1/items/${encodeURIComponent(c.key)}`, m.keys, {
      me: m.me,
      write: m.write,
      since: m.since,
      attached: embedsFrom(c.key, m.files),
      states: (id) => {
        const t = m.lifecycle.states.find((s) => s.id === id)?.text;
        return t ? cap(t) : undefined;
      },
    }),
    ...(forecast ? { forecast } : {}),
    ...(m.blockers ? { blockers: m.blockers } : {}),
    side: { ...sideOf(m), ...(m.agents?.delegation ? { delegation: m.agents.delegation } : {}) },
  };
  return { ...facts, card: oneCard(facts) };
}
