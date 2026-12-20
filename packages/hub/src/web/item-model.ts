/**
 * The page of one tracked item as the app draws it (VAN-5017): the case
 * file item-page.ts drew, laid out as data. What it is part of, its
 * header and state with the moves the gate opens to the reader, the
 * reader's move, what it waits on, its live run, what the work is, its
 * parts and links, its activity, and its properties in a side column.
 * Words a helper the browser cannot run would say come laid out here; keys
 * in prose come as links the hub rendered.
 */
import { stateWords } from '../tracking/event-text.ts';
import type { StartOffer } from '../sprout/item-start.ts';
import type { ConversationState } from '../sprout/contract.ts';
import { listed } from '../tracking/plan-ready.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { choicesOf, untilText } from '../desk/snooze.ts';
import type { KeyLinks } from '@vantage/model';
import type { Card } from '../tracking/read.ts';
import { asksNote, type MoveOption } from '../tracking/gate.ts';
import type { Waited } from '../forecast/read.ts';
import { partDaysText, spanText } from '../tracking/dates.ts';
import { rollupText } from '../tracking/milestone.ts';
import { dueText } from '../tracking/due.ts';
import { moneyLine } from '../money/outcome.ts';
import { evidenceText, pictureSrc, type TickEvidence } from '../tracking/criteria.ts';

/** A tick's picture, to draw beside its line. */
const pictureOf = (key: string, e: TickEvidence): { picture?: { src: string; name: string } } => {
  const src = pictureSrc(key, e);
  return src && 'name' in e ? { picture: { src, name: e.name } } : {};
};
import { calendarDay, dayOf, dayText, whenText } from '../day.ts';
import { heroOf, type Hero } from './item-hero.ts';
import type { Look } from '../tracking/look.ts';
import type { LinkGroup } from '../tracking/related.ts';
import type { StaleCard } from '../tracking/footing-read.ts';
import { proposalModel, workBody, type ProposalModel, type WorkBody } from './item-body.ts';
import type { FloorRun } from '../floor/read.ts';
import { runResult, type ShownRound } from './run-result.ts';
import type { DelegationBox, RunsPanel } from './item-runs-data.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { named } from './marks.ts';
import { escapeHtml } from './html.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { AGENT_LABELS, type InsightActs } from './insight-view.ts';
import { CONFIDENCE_LABELS } from '../tracking/goal-owner.ts';
import { CHART_NOTE, partsHref, type QuestionKind } from './item-tree.ts';
import type { ItemPageModel } from './item-page.ts';
import type { Alignment } from '../tracking/align.ts';
import { goalModel, type GoalModel } from './goal-model.ts';
import { timelineModel, type TimelineModel } from './item-timeline-model.ts';
import { itemUrl } from './work-views.ts';
import { showcasePath } from '../tracking/showcase-rules.ts';
import { forecastOf, type ItemForecast } from './item-forecast.ts';
import type { StartView } from './item-start.ts';
import type { RunSheet } from './item-run.ts';
import type { OrderLead } from './item-order.ts';
import type { OrderPage } from './order-page.ts';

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
  /** Where it leads: on along the track, back along it, or aside out of it (declined, a repeat, parked). */
  readonly way: 'on' | 'back' | 'aside';
  /** It starts the work by hand, for a reader whose agents can start it: the last choice, in the menu (VANW-2145). */
  readonly byHand?: true;
}

/** One state of the track across the page's head: passed, the one it stands in, or still ahead. */
export interface TrackStep {
  readonly text: string;
  readonly at: 'past' | 'now' | 'next';
}

/** What one property says. */
export type PropValue =
  | { readonly kind: 'people'; readonly who: readonly string[]; readonly also?: readonly string[] }
  | { readonly kind: 'nobody' }
  | { readonly kind: 'agent'; readonly who: string; readonly words: string }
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

/** An item's runs as its page draws them: each round with what it brought laid out. */
/** The runs as the page draws them: each round with what it brought, and the question rendered from its Markdown. */
export type RunsShown = Omit<RunsPanel, 'rounds'> & { readonly rounds: readonly ShownRound[] };

export interface ItemModel {
  readonly key: string;
  readonly title: string;
  readonly cls: Card['class'];
  readonly api: string;
  /** Its own page, for its key chip. */
  readonly href?: string;
  readonly kind: string;
  readonly flow?: { readonly href: string; readonly text: string };
  readonly plan?: string;
  readonly source?: { readonly said: string; readonly ticket: string; readonly url: string };
  readonly partOf?: { readonly above: readonly ChainStep[]; readonly parent: ParentRef };
  /** Who asked for it, when someone did. */
  readonly asker?: string;
  /** The day it was filed, as a person says it. */
  readonly filed: string;
  /** Where it stands, the moves open to the reader, and what the first of them decides, in a child's words (VAN-0010). */
  readonly state: { readonly text: string; readonly moves: readonly MoveModel[]; readonly ask?: string; /** The move that leads, by where it goes, when it is not the first move on: Done on a step that is the reader's. */ readonly lead?: string; /** Where the reader's move is, when it is on other items: the steps an order's goals wait on. */ readonly steps?: readonly KeyRef[]; /** Whether the one fold names the reader as who moves next (ORC-4026). */ readonly yours: boolean; /** Where it stands and who works it, in a sentence a person reads at a glance. */ readonly says: string };
  /** The step's Sprout button (VAN-5043), and whether it leads: it does while the plan lacks what its approval needs. */
  readonly sprout?: { readonly button: string; readonly lead: boolean; /** The reader's own conversation on the item now (VAN-5085), on this step or working it: the button opens it. */ readonly open?: { readonly id: string; readonly state: ConversationState; readonly works: 'step' | 'start' } };
  /** A ready plan's writer, by address, for Send back: a note that tells them what to change. */
  readonly sendBack?: string;
  /** Its kind's states that lead to done, in order; absent when it stands aside of them (parked) or its kind has one state. */
  readonly track?: readonly TrackStep[];
  /** The head of the page in its look: a certificate, building, paused, on someone's word, or dropped; none for a planned item. */
  readonly hero?: Hero;
  readonly owner: string | null;
  /** Who works on it now. */
  readonly holders: readonly string[];
  readonly horizon?: string;
  readonly size?: string;
  /** Its kind's choice labels the reader may set from the page, each with its value now. */
  readonly choices: readonly { readonly name: string; readonly title: string; readonly value?: string; readonly options: readonly string[] }[];
  /** The day it starts and the day it is due (VAN-3140), and whether the reader may set them. */
  readonly days: { readonly start?: string; readonly due?: string; readonly edit: boolean };
  /** Whether the reader may name its owner (`PUT /items` with `owner`) and who works on it (`POST /items/<key>/hold` with `person`) from the page (VANW-913). */
  readonly assign?: { readonly owner: boolean; readonly hold: boolean };
  /** Who an agent's live claim is for, when the reader may stop its run. */
  readonly stops?: string;
  /** Start: every place a run of it may go, the one a press takes, and why there is none (ORC-0077 point 10). */
  readonly start?: StartOffer;
  readonly author: boolean;
  /** Whether an agent will read a note sent now (VAN-5039). */
  readonly noteReach?: string;
  readonly held: boolean;
  readonly watching: boolean;
  /** For an open item: the snooze choices of its workspace, and when it comes back if the reader snoozed it (VAN-3141). */
  readonly snooze?: { readonly choices: readonly string[]; readonly until?: string; readonly auto?: boolean; readonly follows?: string };
  /** Its Done when lines not yet met, and a move to done with no note, for the reader's move. */
  readonly move: { readonly open: readonly string[]; readonly done?: string };
  readonly agents?: { readonly runs: RunsShown; readonly floor?: FloorRun };
  readonly reader: string;
  readonly me?: string;
  readonly stale?: StaleCard;
  /** Delivery that failed on a stage's evidence and sent it back (VAN-3064), until newer evidence for that stage succeeds. */
  readonly failed?: { readonly stage: string; readonly what: string; readonly link?: string; readonly at: string };
  /** How it was weighed against its program's lines (VAN-3151): the verdict in a line, the line it goes against, and the brief. */
  readonly alignment?: { readonly words: string; readonly stands: boolean; readonly line?: Prose; readonly brief: Prose };
  readonly waits?: Prose;
  readonly standing?: { readonly rows: readonly { readonly text: string; readonly repo: string; readonly full: string; readonly sha: string; readonly at: string }[]; readonly barred: readonly { readonly labels: readonly string[]; readonly why: string }[] };
  readonly proposal?: ProposalModel;
  readonly body?: { readonly kind: 'insight'; readonly lead?: Prose; readonly rest?: Prose; readonly acts?: InsightActs } | WorkBody;
  readonly goal?: GoalModel;
  readonly criteria?: { readonly words: string; readonly rows: readonly { readonly n: number; readonly text: string; readonly met?: string; readonly picture?: { readonly src: string; readonly name: string } }[] };
  readonly parts?: { readonly total: number; readonly done: number; readonly rows: readonly { readonly key: string; readonly url: string; readonly title: string; readonly cls: Card['class']; readonly look: Look; readonly state: string; readonly owner: string | null; readonly holder?: string; readonly when?: string; readonly setsDate: boolean; readonly away?: string }[]; readonly sealed: readonly { readonly cls: Card['class']; readonly state: string }[]; readonly more?: More; readonly hidden: number; readonly add?: string };
  /** Shape this: the batch that hands it to the owner's agents to chart. */
  readonly chart?: Readonly<Record<string, unknown>>;
  /** Handed to the owner's agents to chart, and waiting for one to take it. */
  readonly charting?: true;
  /** Its owner may say what is wrong with it now that it shipped (VAN-3135). */
  readonly feedback?: true;
  readonly stamp?: { readonly starter: boolean; readonly open: string };
  /** Find proof: the route that reads the reader's mail and Teams for a message that proves the item (VAN-3207). */
  readonly findProof?: string;
  /** Its run sheet, when it is an initiative with open parts (VAN-3181). */
  readonly run?: RunSheet;
  /** The order it is, or the open order that holds it, which the page leads with (VANW-2145). */
  readonly order?: OrderLead;
  /** For an order: its own page, in place of a work item's (VAN-5049). */
  readonly orderPage?: OrderPage;
  readonly steps?: { readonly copies: number; readonly rows: readonly { readonly key: string; readonly href: string; readonly title: string; readonly words: string }[]; readonly hidden: number };
  readonly frontier?: { readonly groups: readonly { readonly title: string; readonly rows: readonly FrontRow[] }[]; readonly more?: More; readonly hidden: number };
  readonly question?: QuestionKind;
  readonly links?: { readonly groups: readonly LinkGroup[]; readonly hidden: number };
  /** Each file, and for the reader who may remove it, the address its remove control sends DELETE to. */
  readonly files: readonly { readonly name: string; readonly href: string; readonly size: string; readonly remove?: string }[];
  readonly timeline: TimelineModel;
  /** When it should be done, leading the page (item-forecast.ts). */
  readonly forecast?: ItemForecast;
  /** Whether it can start, and what stops it, in the order to clear them (item-start.ts). */
  readonly blockers?: StartView;
  /** Work it waits on that was set aside, such as a declined item: the card says so, and its forecast waits. */
  readonly dropped?: readonly { readonly key: string; readonly url?: string; readonly title?: string; readonly state: string; readonly since?: string }[];
  readonly side: { readonly who: readonly Prop[]; readonly plan: readonly Prop[]; readonly whence: readonly Prop[]; readonly delegation?: DelegationBox };
}

const STANDS: Record<Card['class'], string> = { 'not-started': 'has not started', 'in-progress': 'is under way', done: 'is done', parked: 'is parked' };
const KIND_TEXT = { release: 'Released in', branch: 'On branch', deployed: 'Deployed to', tested: 'Tests passed in' } as const;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const list = (parts: readonly string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`);
const days = (n: number): string => `${n} day${n === 1 ? '' : 's'}`;
/** A scope the tree does not name, as a person says it: "program:shop" is "shop, a program". */
const scopeWords = (scope: string): string => scope.replace(/^([a-z-]+):(.+)$/, (_, kind: string, name: string) => `${name}, a ${kind}`);

/** The runs as the page draws them: each round with what it brought; the question goes to the chat's question card as it was asked (VAN-3142). */
function runsShown(r: RunsPanel, m: ItemPageModel, api: string): RunsShown {
  // Newest first by when the hub last heard from each: a round that still reports leads one started after it and gone quiet.
  const heard = (x: RunsPanel['rounds'][number]): string => [x.at, x.end?.at, x.acted?.at, x.steps[x.steps.length - 1]?.at].filter((t): t is string => !!t).sort().pop() ?? x.at;
  const rounds = [...r.rounds].sort((a, b) => heard(b).localeCompare(heard(a)));
  return { ...r, rounds: rounds.map((x) => ({ ...x, result: runResult(x, m.files, m.keys, api) })) };
}

/** An item's alignment as its page draws it. */
function alignmentModel(key: string, a: Alignment, keys: KeyLinks): NonNullable<ItemModel['alignment']> {
  const verdict = a.verdict === 'fits' ? "It fits the program's lines" : 'It goes against a line of the program';
  return {
    words: `${verdict}, says ${a.by}, ${dayOf(a.at)}${a.current ? '' : '. It changed since, so this no longer stands'}.`,
    stands: a.current,
    ...(a.line ? { line: { html: `${keyedHtml(a.line.ref, keys)}: &ldquo;${escapeHtml(a.line.quote)}&rdquo;` } } : {}),
    brief: { html: bodyHtml(`${key}-al`, a.brief, keys) },
  };
}

/** A warning when the forecast waits on work that has not started or is parked: this item cannot finish before it. */
function waitsProse(c: Card, keys: KeyLinks): Prose | undefined {
  const blockers = (c.outlook?.waits ?? []).filter((w: Waited) => w.class === 'not-started' || w.class === 'parked');
  if (!blockers.length) return undefined;
  const one = (w: Waited): string => (w.title ? `${keyedHtml(w.key, keys)}, ${escapeHtml(w.title.replace(/`/g, '').replace(/[.\s]+$/, ''))},` : escapeHtml(w.key));
  const first = c.class === 'in-progress' ? 'This work is under way, but it cannot finish before ' : 'It cannot finish before ';
  return { html: `<b>Waits on ${list(blockers.map((w) => keyedHtml(w.key, keys)))}</b>${list(blockers.map((w) => `${one(w)} ${STANDS[w.class!]}`))}. ${first}${blockers.length > 1 ? 'they do' : 'that does'}.` };
}

/**
 * Where it stands and who works it, in plain words: its state and since
 * when, then the run that works it now, the run it waits to resume, the
 * people on it, or that nobody is. Every fact is one the card keeps.
 */
export function standsOf(c: Card, me?: string, starts = false, filedBy?: string): string {
  const day = dayText(filedBy ? c.filed : c.since);
  const on = day in AT_DAY ? day : `on ${day}`;
  // Where it was filed, nothing has moved it: who filed it and when says more than its state's name.
  const head = filedBy ? `Filed by ${filedBy === me ? 'you' : filedBy} ${on}.` : c.class === 'done' ? `${cap(c.stateText)} ${on}.` : `${cap(c.stateText)} since ${day}.`;
  const people = c.holders.map((h) => (h === me ? 'you' : h));
  // An agent working for the reader says no "for": the page names the reader as you.
  const by = c.working && me ? c.working.by.replace(` for ${me}`, '') : c.working?.by;
  // Sprout working it says so: its claim alone would name only its person.
  const who = c.talking?.[0]?.works === 'start'
    ? talkingSays(c.talking, me)
    : c.working
    ? named(`${by} works on it now.`)
    : c.talking
      ? talkingSays(c.talking, me)
    : c.resume
      ? `Paused: ${c.resume.agent} can pick it up again until ${whenText(c.resume.until)}.`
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

/** Who works the item in a conversation now (VAN-5085), in a sentence: on its step with Sprout, or Sprout working it to done. */
function talkingSays(talking: NonNullable<Card['talking']>, me?: string): string {
  const t = talking[0]!;
  const who = t.by === me ? 'you' : t.by;
  // Work between turns is still the item's work under way: it says so, and never that nobody started it.
  if (t.works === 'start') return t.state === 'working' ? `Sprout works it for ${who} now.` : t.state === 'waiting' ? `Sprout works it for ${who}, and waits on ${who === 'you' ? 'your' : 'their'} reply.` : `${cap(who)} started it. Sprout's work on it is open, between turns.`;
  const others = talking.length > 1 ? ` with ${talking.length - 1} more` : '';
  // Where the conversation stands is said only to its person: its words are theirs (VAN-5029).
  const stands = t.by === me ? ` ${TALK_STANDS[t.state]}` : '';
  return `${cap(who)}${others} ${who === 'you' || others ? 'are' : 'is'} on this step with Sprout.${stands}`;
}

/** Where the reader's own conversation on the step stands, in a sentence. */
const TALK_STANDS: Readonly<Record<ConversationState, string>> = { working: 'Sprout is at work now.', waiting: 'Sprout waits on your reply.', done: 'Sprout answered: your turn.', failed: 'Its last turn failed.' };

/** The reader's own conversation on the item now (VAN-5085): the one on its step, else the one working it. One button opens it, whatever opened it. */
function openOf(c: Card, reader: string | undefined): { open?: { id: string; state: ConversationState; works: 'step' | 'start' } } {
  const mine = c.talking?.filter((x) => x.userId === reader) ?? [];
  const t = mine.find((x) => x.works === 'step') ?? mine[0];
  return t ? { open: { id: t.id, state: t.state, works: t.works } } : {};
}

/** The button that continues the reader's conversation on an item with no step of Sprout's. */
const CONTINUE = 'Continue in Sprout';

/** The reader's own agents hold the next move and none works it: nothing moves until the reader starts one. */
const startsIt = (m: ItemPageModel): boolean => m.card.moving?.kind === 'queue' && m.card.moving.who === `agents:${m.reader}` && !m.card.working && !m.card.resume && !m.card.holders.length && (!!m.step || !!m.start);

/** Whether the next press is the reader's (ORC-4026): the move is theirs, it is their own agents' and they start them, or a step before its start is theirs. */
const yoursOf = (m: ItemPageModel): boolean => (m.card.moving?.kind === 'person' && m.card.moving.who === m.reader) || startsIt(m) || !!m.blockers?.steps.some((s) => s.yours);

/** The work an open item waits on that was set aside: it cannot be built as written. */
function droppedOf(c: Card): NonNullable<ItemModel['dropped']> {
  if (c.class === 'done' || c.class === 'parked') return [];
  const waits = c.related.links.find((g) => g.label === 'Waits on')?.targets ?? [];
  return waits.filter((t) => t.state?.cls === 'parked').map((t) => ({ key: t.text, ...(t.url ? { url: t.url } : {}), ...(t.title ? { title: t.title } : {}), state: t.state!.text.toLowerCase(), ...(t.state!.since ? { since: dayText(t.state!.since) } : {}) }));
}

/** The near days a sentence says bare: "since today", not "since on today". */
const AT_DAY: Readonly<Record<string, true>> = { today: true, yesterday: true, tomorrow: true };

/** The side column's properties: who answers for it and works it, its plan, and where it comes from. */
function sideOf(m: ItemPageModel): Pick<ItemModel['side'], 'who' | 'plan' | 'whence'> {
  const c = m.card;
  const row = (label: string, value: PropValue): Prop => ({ label, value });
  const people = (who: readonly string[]): PropValue => (who.length ? { kind: 'people', who } : { kind: 'nobody' });
  const also = [...(c.holders.length === 1 && c.holders[0] === c.owner ? ['Working on it'] : []), ...(c.asker && c.asker === c.owner ? [c.trackerWords ? 'Reporter' : 'Asker'] : [])];
  const who = [
    row(c.trackerWords ? 'Assignee' : 'Owner', c.owner ? { kind: 'people', who: [c.owner], ...(also.length ? { also } : {}) } : { kind: 'nobody' }),
    row('Working on it', people(c.holders)),
    // A run whose bridge beats works it now; one with no bridge holds it until its claim runs out (VAN-3080).
    ...(c.working ? [row('Working', { kind: 'agent', who: c.working.by, words: named(c.working.seen ? `${c.working.by}, working now` : `${c.working.by}, until ${whenText(c.working.until)}`) })] : []),
    ...(c.talking ?? []).map((t) => row('In Sprout', { kind: 'agent', who: 'Sprout', words: `${t.by === m.me ? 'You' : t.by}, ${t.works === 'step' ? 'on this step' : 'working it'}, since ${whenText(t.since)}` })),
    ...(c.resume ? [row('Working', { kind: 'agent', who: c.resume.agent, words: `Paused. ${c.resume.agent} can pick it up again until ${whenText(c.resume.until)}.` })] : []),
    // The Delegation section says it whole where the page has one; the row is for an item with none.
    ...(c.delegated && !m.agents?.delegation ? [row('Given to agents', { kind: 'text', text: named(c.delegated) })] : []),
    ...(c.asker && c.asker !== c.owner ? [row(c.trackerWords ? 'Reporter' : 'Asked by', { kind: 'people', who: [c.asker] })] : []),
    ...(c.askedBy ? [row(`${c.askedBy.length} ${c.askedBy.length === 1 ? 'person' : 'people'} asked`, { kind: 'people', who: c.askedBy })] : []),
    ...(c.watchers.length ? [row('Watching', { kind: 'faces', who: c.watchers })] : []),
  ];
  // A label the reader sets from the page is said there, with its control.
  const set = new Set((m.choices ?? []).map((l) => l.name));
  // A goal's Goal section says its owner's confidence, with its day.
  const shown = Object.entries(c.labels).filter(([k]) => !(c.due && k === 'due') && !(m.insight && AGENT_LABELS.has(k)) && !(c.goal && (CONFIDENCE_LABELS as readonly string[]).includes(k)) && !set.has(k));
  const keyed = (text: string): PropValue => ({ kind: 'keyed', html: keyedHtml(text, m.keys) });
  const plan = [
    row('State', { kind: 'state', cls: c.class, text: c.stateText, since: dayText(c.since) }),
    ...(c.due ? [row('Due', { kind: 'text', text: dueText(c.due), ...(c.due.overdue ? { bad: 'Overdue' } : {}) })] : []),
    ...shown.map(([k, v]) => row(cap(k), keyed(String(v)))),
    ...(c.span ? [row('Dates', { kind: 'text', text: spanText(c.span) })] : []),
    ...(c.partDays ? [row('Parts', { kind: 'text', text: partDaysText(c.partDays) })] : []),
    ...(c.milestone ? [row('Milestone', { kind: 'text', text: rollupText(c.milestone) })] : []),
    ...(c.exposure ? [row('Risk', { kind: 'text', text: c.exposure })] : []),
    // A milestone's forecast has no outlook yet: its line stays here.
    ...(c.forecast && !c.outlook ? [row('Forecast', keyed(c.forecast))] : []),
    ...(c.money ? [row('Budget', { kind: 'text', text: moneyLine(c.money), ...(c.money.over ? { bad: 'Over budget' } : {}) })] : []),
    ...(c.proof ? [row('Shipped in', keyed(c.proof))] : []),
  ];
  const whence = [
    ...(c.scope ? [row('Area', { kind: 'text', text: m.scopeText ?? scopeWords(c.scope) })] : []),
    ...(c.unreadable ? [row('Cannot read', { kind: 'text', text: c.unreadable.join('; ') })] : []),
    // A mirrored item says where it is kept and where to change it, while its workspace mirrors (VAN-3076).
    ...(c.mirrored && c.source
      ? [row('Source', { kind: 'code', before: trackerName(c.source.tracker), text: c.source.ticket }), row('Read only in Vantage', { kind: 'text', text: 'Yes' }), row('Edit at', { kind: 'link', href: c.mirrored.editAt, text: `Change it in ${trackerName(c.source.tracker)}` })]
      : c.ref ? [row('Their ID', { kind: 'code', text: c.ref })] : []),
    ...(c.revision ? [row('Version', { kind: 'code', text: c.revision })] : []),
    ...(m.lifecycleUrl || m.flowUrl ? [] : [row('Steps', { kind: 'text', text: 'Standard' })]),
  ];
  return { who, plan, whence };
}

/** Whether agents can work it for the reader: it is handed to agents, or the reader may start a run of it. */
const agentsCan = (m: ItemPageModel): boolean => !!m.card.delegated || !!m.start?.default || !!m.start?.picks.length;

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
    .map((o) => ({ to: o.to, label: `${cap(o.label)}, to ${o.toText}`, button: cap(o.label), note: asksNote(o.needs) ? (o.needs.includes('note') ? 'required' : 'optional') : 'none', way: way(o.to), ...(way(o.to) === 'on' && starts(o.to) ? { byHand: true as const } : {}) }));
}

/**
 * What the reader's first move on decides, as one plain question: whether
 * to take the work on at all, out of the first state; whether its plan is
 * ready to build, out of shaping into ready on the agentic base; or else
 * the step it takes it to.
 */
function askOf(m: ItemPageModel, moves: readonly MoveModel[]): string | undefined {
  const lead = moves.find((o) => o.way === 'on');
  if (!lead) return undefined;
  const first = m.lifecycle.states[0];
  if (m.task) return myStep(m)?.ask;
  if (first?.id === m.lifecycle.at && first.class === 'not-started') return 'Should we do this?';
  if (m.lifecycle.at === 'shaping' && lead.to === 'ready') return 'Is the design ready to build?';
  return undefined;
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
 * The Shaping card (VAN-5043): a plan that lacks what its approval needs
 * says what is missing and offers no Approve; a ready one says who wrote it
 * and asks whether it is good enough to build, with Send back to its writer.
 */
function shapeOf(m: ItemPageModel, all: readonly MoveModel[]): { readonly moves: readonly MoveModel[]; readonly ask?: string; readonly short: boolean; readonly sendBack?: string } {
  const plan = m.card.plan;
  if (!plan) return { moves: all, short: false };
  if (!plan.ready) return { moves: all.filter((o) => o.to !== plan.to), ask: `Its plan is not ready. It needs ${listed(plan.missing)}.`, short: true };
  const approves = all.some((o) => o.to === plan.to);
  const by = plan.by ? `Written by ${plan.by}. ` : '';
  return {
    moves: all,
    ask: approves ? `${by}Is this design good enough to build?` : `${by}The design is ready for its approval.`,
    short: false,
    ...(approves && plan.writer && plan.writer !== m.me ? { sendBack: plan.writer } : {}),
  };
}

/** The states that lead to done, marked passed, now, or ahead; none for an item standing aside of them. */
function trackOf(l: ItemPageModel['lifecycle']): TrackStep[] | undefined {
  const path = l.states.filter((s) => s.class !== 'parked');
  const now = path.findIndex((s) => s.id === l.at);
  if (now < 0 || path.length < 2) return undefined;
  return path.map((s, i) => ({ text: cap(s.text), at: i < now ? 'past' : i === now ? 'now' : 'next' }));
}

const stepOf = (x: ItemPageModel['card']['related']['chain'][number]): ChainStep => ({ key: x.key, url: x.url, title: x.title, state: { text: cap(x.state.text), cls: x.state.cls } });

/** The page of one item, laid out for the app. */
export function itemModel(ws: AccessibleWorkspace | undefined, m: ItemPageModel): ItemModel {
  const c = m.card;
  const api = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const r = c.related;
  const parent = r.chain[r.chain.length - 1];
  const home = (k: string): string => itemUrl(r.workspace, k);
  const flow = m.flowUrl ? { href: m.flowUrl, text: 'How it flows' } : m.lifecycleUrl ? { href: m.lifecycleUrl, text: 'How it moves' } : undefined;
  const label = (k: string): string | undefined => (typeof c.labels[k] === 'string' ? (c.labels[k] as string) : undefined);
  const horizon = label('horizon');
  const size = label('size');
  const goal = c.goal ? goalModel(c.key, c.goal, { history: [], attestations: [], attests: false, ...m.goalPage, author: m.author }, r.workspace, c.title) : undefined;
  // A goal lists its children in its own section; its Parts keep only the way to add one.
  const shownParts = c.goal ? [] : r.parts;
  const partsTotal = c.goal ? 0 : r.partsTotal;
  const partsHidden = c.goal ? 0 : r.partsHidden;
  const sealed = c.goal ? [] : r.partsSealed;
  const add = m.author && m.partKinds.length ? `Add a part by its key, like ${m.partKinds[0]!}-12` : undefined;
  const f = m.frontier;
  const question = m.author ? m.questionKind : undefined;
  const entries = m.insight ? m.timeline.map((e) => ({ ...e, changes: e.changes.filter((x) => !AGENT_LABELS.has(x.field.toLowerCase())) })) : m.timeline;
  // Moves barred for one reason share one line: approve and send back are usually barred together.
  const shaped = shapeOf(m, movesOf(m));
  const moves = shaped.moves;
  const proposal = c.proposal ? proposalModel(c.key, c.proposal, !!m.accepts && !c.proposal.stale.length, m.keys) : undefined;
  // An open proposal asks where its changes go (VAN-5017); its owner answers on its cards.
  const ask = (proposal?.open ? proposal.ask : undefined) ?? shaped.ask ?? askOf(m, moves);
  // The reader approves it when a move open to them takes it to a done state.
  const approves = m.moves.some((o) => m.lifecycle.states.find((x) => x.id === o.to)?.class === 'done');
  const forecast = forecastOf(c, m.keys, approves);
  const hero = c.goal || m.insight ? undefined : heroOf(c, m.evidence ?? [], { total: partsTotal, done: c.goal ? 0 : r.partsDone }, m.me, !!m.findsProof);
  const byWhy = new Map<string, string[]>();
  for (const b of m.barred ?? []) byWhy.set(b.why, [...(byWhy.get(b.why) ?? []), b.label]);
  return {
    key: c.key,
    title: c.title,
    cls: c.class,
    api,
    ...(ws ? { href: itemUrl(ws.slug, c.key) } : {}),
    kind: c.kindName,
    ...(flow ? { flow } : {}),
    ...(ws && r.partsTotal ? { plan: partsHref(ws.slug, c.key) } : {}),
    ...(c.source ? { source: { said: `${c.source.live ? 'Mirrored from' : 'Came from'} ${trackerName(c.source.tracker)} ${c.source.ticket}`, ticket: c.source.ticket, url: c.source.url } } : {}),
    ...(parent ? { partOf: { above: r.chain.slice(0, -1).map(stepOf), parent: { ...stepOf(parent), ...(m.parent?.parts.total ? { parts: m.parent.parts } : {}), ...(m.parent?.asks ? { asks: m.parent.asks } : {}), ...(m.parent?.question ? { question: m.parent.question } : {}) } } } : {}),
    ...(c.asker ? { asker: c.asker } : {}),
    filed: dayText(c.filed),
    state: { text: cap(c.stateText), moves, ...(ask ? { ask } : {}), ...(myStep(m) ? { lead: myStep(m)!.lead } : {}), ...(m.yourSteps?.length ? { steps: m.yourSteps } : {}), yours: yoursOf(m), says: standsOf(c, m.me, startsIt(m), m.lifecycle.states[0]?.id === c.state ? (c.asker ?? undefined) : undefined) },
    ...(droppedOf(c).length ? { dropped: droppedOf(c) } : {}),
    ...(m.step ? { sprout: { button: m.step.button, lead: shaped.short || !moves.some((o) => o.way === 'on'), ...openOf(c, m.reader) } } : openOf(c, m.reader).open ? { sprout: { button: CONTINUE, lead: false, ...openOf(c, m.reader) } } : {}),
    ...(shaped.sendBack ? { sendBack: shaped.sendBack } : {}),
    ...(trackOf(m.lifecycle) ? { track: trackOf(m.lifecycle)! } : {}),
    ...(hero ? { hero } : {}),
    owner: c.owner,
    holders: c.holders,
    ...(horizon ? { horizon } : {}),
    ...(size ? { size } : {}),
    // A goal's confidence is its owner's word, said in its Goal section; a field cannot set it.
    choices: (m.choices ?? []).filter((l) => !(c.goal && (CONFIDENCE_LABELS as readonly string[]).includes(l.name))).map((l) => ({ name: l.name, title: l.title, options: l.choices, ...(label(l.name) ? { value: label(l.name)! } : {}) })),
    days: { ...(label('start') ? { start: label('start')! } : {}), ...(label('due') ? { due: label('due')! } : {}), edit: m.author && !c.mirrored },
    assign: { owner: m.author && !c.mirrored, hold: m.author && !c.mirrored && c.class !== 'done' },
    ...(m.stops ? { stops: m.stops } : {}),
    ...(m.noteReach ? { noteReach: m.noteReach } : {}),
    ...(m.blockers ? { blockers: m.blockers } : {}),
    // Nobody works a proposal: its owner answers it, so no run starts from it.
    ...(m.start && !c.proposal ? { start: m.start } : {}),
    author: m.author,
    held: m.held,
    watching: m.watching,
    ...(c.class === 'done' || c.class === 'parked' ? {} : { snooze: { choices: choicesOf(ws?.settings).map((x) => x.label), ...(m.snoozed?.until ? { until: untilText(m.snoozed.until), ...(m.snoozed.auto ? { auto: true } : {}) } : {}), ...(m.snoozed?.follows ? { follows: `${m.snoozed.follows.key} ${m.snoozed.follows.title}` } : {}) } }),
    move: { open: (c.criteria ?? []).filter((x) => !x.tick).map((x) => x.text), ...(m.doneTo ? { done: m.doneTo } : {}) },
    ...(m.agents ? { agents: { runs: runsShown(m.agents.runs, m, api), ...(m.agents.floor ? { floor: m.agents.floor } : {}) } } : {}),
    reader: m.reader ?? '',
    ...(m.me ? { me: m.me } : {}),
    ...(c.stale ? { stale: c.stale } : {}),
    ...(c.failed ? { failed: { stage: stateWords(c.failed.stage), what: c.failed.what, ...(c.failed.link ? { link: c.failed.link } : {}), at: c.failed.at } } : {}),
    ...(m.alignment ? { alignment: alignmentModel(c.key, m.alignment, m.keys) } : {}),
    ...(waitsProse(c, m.keys) ? { waits: waitsProse(c, m.keys)! } : {}),
    ...(m.evidence?.length || m.barred?.length
      ? { standing: { rows: (m.evidence ?? []).map((x) => ({ text: `${KIND_TEXT[x.kind]} ${x.name}`, repo: x.repository.split('/').slice(-2).join('/'), full: `${x.repository}@${x.sha}`, sha: x.sha.slice(0, 8), at: x.at })), barred: [...byWhy].map(([why, labels]) => ({ labels, why })) } }
      : {}),
    ...(proposal ? { proposal } : {}),
    ...(m.insight
      ? { body: { kind: 'insight' as const, ...(m.insight.lead ? { lead: { html: keyedHtml(m.insight.lead, m.keys) } } : {}), ...(m.insight.rest ? { rest: { html: bodyHtml(`${c.key}-b`, m.insight.rest, m.keys) } } : {}), ...(m.insight.acts ? { acts: m.insight.acts } : {}) } }
      : c.hasBody ? { body: workBody(c.key, m.body, m.keys) } : {}),
    ...(goal ? { goal } : {}),
    ...(c.criteria?.length ? { criteria: { words: c.criteria.every((x) => x.tick) ? `all ${c.criteria.length} met` : `${c.criteria.filter((x) => x.tick).length} of ${c.criteria.length} met`, rows: c.criteria.map((x) => ({ n: x.n, text: x.text, ...(x.tick ? { met: `${evidenceText(x.tick.evidence)}, ${dayOf(x.tick.at)}`, ...pictureOf(c.key, x.tick.evidence) } : {}) })) } } : {}),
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
    ...(m.charting ? { charting: true as const } : {}),
    ...(m.feedback ? { feedback: true as const } : {}),
    ...(m.chart !== undefined ? { chart: { actions: [{ verb: 'put', item: c.key, delegate: true, key: `chart-${c.key}-${m.chart}-d` }, { verb: 'note', item: c.key, text: CHART_NOTE, to: 'next', key: `chart-${c.key}-${m.chart}-n` }] } } : {}),
    ...(m.findsProof ? { findProof: `/api/v1/day/proof?item=${encodeURIComponent(c.key)}` } : {}),
    ...(m.stamp ? { stamp: { starter: m.stamp.starter, open: `/w/${encodeURIComponent(r.workspace)}/work/` } } : {}),
    ...(m.run ? { run: m.run } : {}),
    ...(m.order ? { order: m.order } : {}),
    ...(m.orderPage ? { orderPage: m.orderPage } : {}),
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
    ...(r.links.length || r.linksHidden ? { links: { groups: r.links, hidden: r.linksHidden } } : {}),
    // Its showcase opens inside Vantage, where it downloads too; every other file downloads.
    files: m.files.map((x) => ({ name: x.name, href: x.id === m.showcaseFile ? showcasePath(r.workspace, c.key) : `${api}/files/${encodeURIComponent(x.id)}`, size: `${x.size.toLocaleString('en-US')} bytes`, ...(x.removable ? { remove: `${api}/files/${encodeURIComponent(x.id)}` } : {}) })),
    timeline: timelineModel(entries, m.older, m.keys, m.me, (id) => {
      const t = m.lifecycle.states.find((s) => s.id === id)?.text;
      return t ? cap(t) : undefined;
    }),
    ...(forecast ? { forecast } : {}),
    ...(m.blockers ? { blockers: m.blockers } : {}),
    side: { ...sideOf(m), ...(m.agents?.delegation ? { delegation: m.agents.delegation } : {}) },
  };
}
