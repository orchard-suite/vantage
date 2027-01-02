/**
 * An item's one card, as its page draws it (VAN-0029, VAN-5084): one line
 * where little is in its way (item-card-line.ts), else a word for where it
 * stands, a sentence, and what is in its way as rows with the root first;
 * then every act the reader has, at most one of them the main button. Every part that has a say (a question, an approval, a run that
 * stopped, its parent's ask, a proposal, what it was approved on, the
 * go that holds it, the run at work, what its start waits on, the moves its gate
 * opens) is folded here, once, into one state. The page draws what this
 * answers and decides nothing itself.
 *
 * The rules the fold keeps. Open work the reader may change always has a
 * way forward on its card. Start is there whenever a builder takes the
 * work (VAN-3211: a person's start wins): it leads, and where work is in
 * the way it brings that work in first, in order. A move that ends the
 * work is in the menu, but for an item made of parts, whose bar keeps it. "Should we do this?" is asked only
 * of a request the team did not file (VAN-3214). Nothing is said to work
 * while nothing does (VAN-5085): the reader's Start run with Sprout counts
 * only while its turn runs or it waits on their reply. Between turns it
 * rests and Resume is the same Start, unless the hub brings it back (item-back.ts).
 */
import { startingWords } from '@vantage/layout';
import { runHref, waitWords } from '../floor/words.ts';
import { sentenceOf, titleOf } from '../tracking/card-box.ts';
import type { AskCard, QuestionCard } from '../tracking/questions.ts';
import type { StartAhead } from '../tracking/start.ts';
import { NEEDS_SOMEONE } from '../tracking/run-shape.ts';
import { agentSays, agentShort } from '../auth/agent-shown.ts';
import { named } from './marks.ts';
import type { FootingChange } from '../tracking/footing-changes.ts';
import { changedSays } from './item-changes.ts';
import { escapeHtml } from './html.ts';
import type { ItemModel, MoveModel } from './item-model.ts';
import type { StepDot } from './item-start.ts';
import { blockedBtns, inLineLine, knowLines, LANDED, readyLine, startingLine, waitsLine, type CardLine } from './item-card-line.ts';
import { waitOnIt } from './go-words.ts'; import { backCard, stoppedCard, wakingCard } from './item-back.ts';
import { ended, num, nth, on, plural, shapes, since, WORDS } from './item-card-words.ts';
import { goesOn, splitSays, type SplitLast } from './item-epic.ts';
import { todoOf } from './item-todo.ts'; import { askedCard, deskCard, deskFirst } from './item-desk.ts';

/** How a button is drawn: the one main button, a plain act, or a quiet one. */
export type Tone = 'primary' | 'plain' | 'ghost';

/** The look of the card's word. */
export type PillLook = 'ready' | 'blocked' | 'work' | 'ask' | 'plain' | 'stop' | 'done';

/** One thing in the item's way, or one thing the card points at. */
export interface CardRow {
  readonly id: string;
  readonly dot: StepDot | 'done';
  readonly key?: string;
  /** What it is, as HTML with its links. */
  readonly html: string;
  /** Where it stands, in a line under it. */
  readonly says?: string;
  /** Answered here: the question it asks the reader. */
  readonly card?: AskCard;
  /** Started from here: work nobody started that a builder takes. */
  readonly start?: { readonly key: string; readonly api: string; readonly tone: Tone; /** The press asks for a yes. */ readonly asks?: true };
  readonly open?: { readonly href: string; readonly label: string; readonly tone: Tone };
}

/** One button of the card's bar. */
export type CardBtn =
  | { readonly kind: 'move'; readonly to: string; readonly label: string; readonly tone: Tone }
  /** Start: a builder takes it, or it runs on the reader's own place. `waits` says something is in its way or beside it, and the card names it. */
  | { readonly kind: 'start'; readonly label: string; readonly tone: Tone; readonly waits: boolean; /** The press wakes the reader's own run of it, which rests, and asks nothing first. */ readonly own?: true; /** It is in line, and the press goes past all it waits on. */ readonly now?: true; /** Its work landed, and the reader says it lacks something: the builder hears that too. */ readonly more?: true; /** The second choice beside the plan: words alone, with no icon. */ readonly bare?: boolean }
  /** Start everything in its way that nobody started, in order, and it last. */
  | { readonly kind: 'chain'; readonly goals: readonly string[]; readonly label: string; readonly tone: Tone }
  /** Start it so it goes on by itself once what it waits on is done. */
  | { readonly kind: 'later'; readonly label: string; readonly tone: Tone }
  /** Start only the first thing in its way. */
  | { readonly kind: 'first'; readonly key: string; readonly api: string; readonly label: string; readonly tone: Tone; /** The press asks for a yes. */ readonly asks?: true }
  /** Start it once the builders on other parts of its parent finish (tracking/start.ts). */
  | { readonly kind: 'after'; readonly label: string }
  /** Start on another place of the reader's, where the card has no Start: beside one, the places are in the menu. */
  | { readonly kind: 'elsewhere' }
  /** The step's Sprout conversation. */
  | { readonly kind: 'sprout'; readonly label: string; readonly tone: Tone }
  | { readonly kind: 'link'; readonly href: string; readonly label: string; readonly tone: Tone }
  /** A Sprout conversation, opened beside the page. */
  | { readonly kind: 'talk'; readonly id: string; readonly label: string; readonly tone: Tone }
  /** Stop the agent at work: its run by id, or the claim it holds. */
  | { readonly kind: 'stop'; readonly run?: string; readonly tone: Tone }
  /** Let a stopped run pick the item up again. */
  | { readonly kind: 'resume'; readonly run: string; readonly label: string; readonly tone: Tone }
  /** The reader stops working on it themselves. */
  | { readonly kind: 'let-go' }
  | { readonly kind: 'run'; readonly act: 'retry' | 'withdraw' | 'refine'; readonly label: string; readonly tone: Tone }
  /** Answer the open question with one of its choices. */
  | { readonly kind: 'answer'; readonly question?: string; readonly option: string; readonly label: string; readonly tone: Tone }
  /** Accept the proposal's ticked changes. */
  | { readonly kind: 'accept' }
  /** Tell the design's writer what to change. */
  | { readonly kind: 'send-back'; readonly label: string }
  | { readonly kind: 'proof'; readonly tone: Tone }
  /** On a request (item-desk.ts): open the note box, take it, or take back the question its asker owes an answer to. */
  | { readonly kind: 'write' | 'take'; readonly label: string; readonly tone: Tone } | { readonly kind: 'unask'; readonly question: string; readonly label: string; readonly tone: Tone }
  | { readonly kind: 'watch' }
  /** What it was approved on still holds, on the changes the card shows: `read` marks them, so a change since is never answered unread. */
  | { readonly kind: 'holds'; readonly read: string };

/** The parts of a question a card may say in its own words. */
export interface Asked {
  readonly ask?: boolean;
  readonly why?: boolean;
  readonly because?: boolean;
}

export interface OneCard {
  /** The state the fold landed in, for the walk test and the page's hooks. */
  readonly at: string;
  readonly pill: { readonly word: string; readonly look: PillLook };
  /** All a slim card says, in place of its word, its sentence, and its rows, which its count opens. */
  readonly line?: CardLine;
  readonly say: string;
  /** Under the sentence, in plain words. */
  readonly say2?: string;
  /** The reader's own builder at work on it now: the conversation that says what it does this minute. */
  readonly live?: { readonly chat: string };
  /** Drawn as one row: what it says, its button, and how the agent's work went (VAN-5106). */
  readonly row?: true;
  /** Under the sentence, as prose the hub rendered. */
  readonly html2?: string;
  readonly rows: readonly CardRow[];
  /** What changed under it since its approval, each in its own words, and a line for what the reader cannot open. */
  readonly changes?: { readonly list: readonly FootingChange[]; readonly hidden?: string };
  /** What the card holds under its sentence: the open question, the approvals, or the proposal's changes. */
  readonly embed?: 'question' | 'approvals' | 'proposal' | 'ask';
  /** What of the question it holds the card's own words say already, so nothing is said twice: the question, why it is asked now, or why the asker picks what they pick. */
  readonly asked?: Asked;
  /** A decision in its way that the reader makes: answered here, on this card. */
  readonly ask?: AskCard;
  readonly fixes?: readonly string[];
  readonly nums?: readonly { readonly big: string; readonly small: string }[];
  readonly note?: string;
  /** What the whole of an epic needs before it can finish, that no start gives it. */
  readonly last?: readonly SplitLast[];
  readonly bar: readonly CardBtn[];
  /** The buttons the menu holds, first in it. */
  readonly more: readonly CardBtn[];
  /** The moves at the bar's end, on an item made of parts alone: the one that ends the work, and the one that drops it. Any other item's are in its menu. */
  readonly ends: readonly { readonly to: string; readonly label: string }[];
  /** The moves in the menu. */
  readonly menu: readonly string[];
  /** Moves that take the work by hand, last in the menu. */
  readonly hand: readonly string[];
  /** Start is offered and not on the bar: it is in the menu. */
  readonly menuStart: boolean;
  /** The reader's other places to run it are in the menu. */
  readonly menuPlaces: boolean;
  /** What it asks of the reader, in a sentence or two as HTML, for its summary (item-todo.ts). */
  readonly todo: string;
}

/** What the fold reads: the item's page, less the answer itself. */
export type ItemFacts = Omit<ItemModel, 'card'>;

/** The reader's own Start run of the item with Sprout, while it is the item's run. */
const startRun = (m: ItemFacts): NonNullable<NonNullable<ItemFacts['sprout']>['open']> | undefined => (m.sprout?.open?.works === 'start' ? m.sprout.open : undefined);

/** Whether something has the item now: an agent on the floor, a live run, or the reader's Start run while its turn runs or it waits on their reply. A Start run between turns rests, and has it no longer. */
export function worksNow(m: ItemFacts): boolean {
  if (m.waking || m.back?.soon) return true;
  const live = m.agents?.runs.live;
  const run = startRun(m);
  return (!!m.agents?.floor && m.agents.floor.state !== 'stopped') || (!!live && live.outcome === null) || run?.state === 'working' || run?.state === 'waiting';
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const link = (href: string | undefined, text: string): string => (href ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text));
/** What a card says before its acts are placed. */
interface Draft {
  readonly at: string;
  readonly pill: readonly [string, PillLook];
  readonly say: string;
  readonly say2?: string | undefined;
  readonly live?: OneCard['live'] | undefined;
  readonly row?: boolean;
  readonly html2?: string | undefined;
  readonly embed?: OneCard['embed'];
  readonly asked?: Asked | undefined;
  readonly ask?: AskCard;
  readonly fixes?: readonly string[];
  readonly nums?: OneCard['nums'];
  readonly note?: string | undefined;
  readonly rows?: readonly CardRow[];
  readonly changes?: OneCard['changes'];
  readonly last?: OneCard['last'];
  readonly line?: CardLine;
  readonly bar: readonly (CardBtn | undefined | false)[];
  /** Acts for the menu. */
  readonly more?: readonly (CardBtn | undefined)[];
  /** Which moves stand at the bar's end: both ends of the work, only the one that ends it, or none. */
  readonly ends: 'both' | 'done' | 'none';
}

/** What stands beside a start, as rows: another part a builder is on, or a plan that holds more than fits. What it waits on has its own row, from its blockers. */
const knowRows = (a: StartAhead | undefined): CardRow[] =>
  (a?.warnings ?? []).flatMap((w) => (w.id === 'waits' ? [] : [{ id: `k:${w.about.key}`, dot: w.id === 'parent' ? ('work' as const) : ('wait' as const), key: w.about.key, html: link(w.about.href, w.about.title ?? w.about.key), ...(w.says ? { says: w.says } : {}) }]));

/** A Start's words: the hub's own when a limit or work under way holds it, and "anyway" only for a start that goes past a wait. */
const startLabel = (label: string, a: StartAhead): string => (a.ask || label === 'Start' || (label === WORDS.check && a.go.label !== 'Start') || (label === WORDS.anyway && !a.warnings.some((w) => w.id === 'waits')) ? a.go.label : label);

/** Its own start stands: nobody paused it, nothing bars it, and no yes holds it. */
const standing = (m: ItemFacts): boolean => !!m.go && !m.go.above && !m.go.paused && !m.go.stuck && !m.go.asks;

/** Its own start is given, and only a wait or a limit holds it: it starts by itself, and a second press would change nothing. Work in its way that nobody started is no line. */
const inLine = (m: ItemFacts): boolean => standing(m) && !!m.ahead && !m.ahead.chain && (!!m.ahead.ask || m.ahead.go.label !== 'Start') && !m.ahead.warnings.some((w) => w.id === 'waits');

/** Where its own start stands before a builder has it. One handed to a conversation at work names no machine: it counts as a builder at work, so nothing is said ahead of a start. */
const startOn = (m: ItemFacts): ItemFacts['starting'] => m.starting ?? (standing(m) && m.go!.move === 'run' && m.builds && !m.ahead && !m.holders.length ? { step: 'opening' } : undefined);

/** The line of work under way to its start. One past its waits, or that a person holds, starts at its turn. */
const lineOf = (m: ItemFacts): CardLine => inLineLine(m.go?.past ? [] : (m.blockers?.steps ?? []), m.ahead, m.go?.move === 'person' || !onlyWork(m));

/** What work in line starts after: the work it waits on, or the limit that holds it. */
function startsAfter(m: ItemFacts): string {
  const steps = m.go?.past ? [] : (m.blockers?.steps ?? []);
  const keys = steps.flatMap((x) => (x.key ? [x.key] : []));
  if (steps.length) return keys.length === steps.length && keys.length < 3 ? `after ${keys.join(' and ')}` : `after ${steps.length === 1 ? 'one other piece' : `${num(steps.length).toLowerCase()} other pieces`} of work`;
  const limit = m.ahead?.queue?.limit;
  return limit ? `when ${limit === 'spend' ? 'spend allows' : 'a builder is free'}` : 'when its turn comes';
}

/** How much started work waits for work nobody started. */
const heldWords = (n: number): string => `Started work is held up: ${waitOnIt(n)}.`;

/** Everything in its way is work, which a start carries: no answer, approval, or day. */
const onlyWork = (m: ItemFacts): boolean => (m.blockers?.steps ?? []).every((x) => x.id.startsWith('w:') && !x.card);

/** What several open asks come to: the answers they need, and the steps. */
function asksOf(cards: readonly QuestionCard[]): string {
  const steps = cards.reduce((n, q) => n + (q.step ? (q.steps?.length ?? 1) : 0), 0);
  const answers = cards.filter((q) => !q.step).length;
  return [...(answers ? [answers === 1 ? 'an answer' : `${num(answers).toLowerCase()} answers`] : []), ...(steps ? [steps === 1 ? 'a step' : `${num(steps).toLowerCase()} steps`] : [])].join(' and ');
}

/** The one answer: the card the page draws. */
export function oneCard(m: ItemFacts): OneCard {
  const runs = m.agents?.runs;
  const live = runs?.live ?? null;
  const floor = m.agents?.floor;
  const q = runs?.question;
  const carded = runs?.decides ?? [];
  const open = m.cls !== 'done' && m.cls !== 'parked';
  const working = worksNow(m) || !!m.fenced;
  const moves = m.state.moves.filter((o) => !carded.includes(o.to));
  const doneMv = moves.find((o) => o.way === 'on' && o.done);
  const dropMv = moves.find((o) => o.way === 'aside');
  const backMv = moves.find((o) => o.way === 'back');
  const onMv = moves.find((o) => o.way === 'on' && !o.done && !o.byHand);
  const you = (who: string): string => (who === m.me ? 'you' : who);
  // A move's button: the work type's own word, but for the two a person says another way.
  const label = (o: MoveModel): string => (o.way === 'back' && m.cls === 'done' ? WORDS.again : o.way === 'back' && m.cls === 'parked' ? WORDS.back : o.to === 'duplicate' ? WORDS.duplicate : o.button);
  const mv = (o: MoveModel | undefined, tone: Tone, words?: string): CardBtn | undefined => (o ? { kind: 'move', to: o.to, label: words ?? label(o), tone } : undefined);
  // Start: a builder takes it, or the reader has a place of their own to run it. Only a run at work takes it away.
  // Whoever may only ask for a start has nothing to ask while one stands, or waits for its yes.
  const press = (!!m.builds || !!m.start?.default) && !(m.ahead?.ask && (standing(m) || m.go?.asks));
  const offers = open && !working && (press || !!m.start?.picks.length);
  const start = (words: string, tone: Tone, waits = false, bare = false): CardBtn | undefined => (offers && press ? { kind: 'start', label: words, tone, waits, ...(bare ? { bare } : {}) } : undefined);
  const places = offers && (m.start?.picks.length ?? 0) > (m.start?.default ? 1 : 0);
  // Work in line may go past what it waits on, quietly; whoever may only ask for a start may not.
  const skip: CardBtn | undefined = offers && press && !m.ahead?.ask ? { kind: 'start', label: WORDS.ahead, tone: 'ghost', waits: true, now: true, bare: true } : undefined;
  const elsewhere: CardBtn | undefined = places && !press ? { kind: 'elsewhere' } : undefined;
  // The reader's Start run with Sprout, and whether it rests between turns: then the conversation of whoever works the item now comes first.
  const mine = startRun(m);
  const rests = !!mine && mine.state !== 'working' && mine.state !== 'waiting';
  const talk = (tone: Tone): CardBtn | undefined => (m.sprout?.open && !(rests && floor) ? { kind: 'talk', id: m.sprout.open.id, label: WORDS.conversation, tone } : floor ? { kind: 'link', href: runHref(floor.id), label: WORDS.conversation, tone } : undefined);
  // The agent on it stopped, and waits on a person: nothing says it is at work then (VAN-5085).
  const halts = floor && !(mine && !rests) ? waitWords(floor, m.reader) : undefined;
  const stop: CardBtn | undefined = floor?.claimed ? { kind: 'stop', run: floor.id, tone: 'plain' } : m.stops ? { kind: 'stop', tone: 'plain' } : undefined;
  const sprout = (tone: Tone, words?: string): CardBtn | undefined => (m.sprout ? { kind: 'sprout', label: words ?? (m.sprout.open ? 'Continue in Sprout' : m.sprout.button), tone } : undefined);
  // What is in its way, as rows, the root first. The first act that clears something leads, unless the card has a main button of its own.
  const inWay = (leads: boolean): CardRow[] => {
    let led = !leads;
    return (m.blockers?.steps ?? []).map((x): CardRow => {
      const lead = !led && (!!x.start || (!!x.yours && !!x.open));
      led ||= lead;
      const tone: Tone = lead ? 'primary' : x.dot === 'work' ? 'plain' : 'ghost';
      return { id: x.id, dot: x.dot, ...(x.key ? { key: x.key } : {}), html: x.html, ...(x.says ? { says: x.says } : {}), ...(x.card ? { card: x.card } : {}), ...(x.start ? { start: { ...x.start, tone: lead ? 'primary' : 'plain' } } : x.open ? { open: { ...x.open, tone } } : {}) };
    });
  };
  // Work under way that waits on other work says so under what it is doing: it cannot finish before that does.
  const under = m.cls === 'in-progress' && m.blockers?.steps.length ? { rows: inWay(false), note: `It cannot finish before ${m.blockers.steps.length === 1 ? 'this does' : 'these do'}.` } : {};
  const byClass: Draft['ends'] = !open || !m.author ? 'none' : m.cls === 'in-progress' ? 'done' : 'both';

  // Its parts, when it is an epic: the card speaks for them all, and its Start gives each a builder of its own.
  const epic = m.split?.epic && m.split.open ? m.split : undefined;

  // The hub ran its builder, so the card has the shape of that work to show.
  const worked = !!m.agents?.stretches?.length;

  const folded = ((): Draft => {
    // 1. A question or a step the item waits on: the answer is the move (VAN-3147).
    const needs = !!live && live.outcome !== null && NEEDS_SOMEONE.includes(live.outcome) && live.acted === null && !!runs?.author;
    const retry: readonly (CardBtn | undefined)[] = needs && m.ahead?.ask ? [start('Try again', q ? 'plain' : 'primary'), { kind: 'run', act: 'withdraw', label: 'Withdraw', tone: 'ghost' }] : needs ? [live.retry === false ? undefined : { kind: 'run', act: 'retry', label: 'Try again', tone: q ? 'plain' : 'primary' }, { kind: 'run', act: 'refine', label: 'Change and try again', tone: !q && live.retry === false ? 'primary' : 'plain' }, { kind: 'run', act: 'withdraw', label: 'Withdraw', tone: 'ghost' }] : [];
    const gaveUp = q && !runs?.more?.length && !needs ? stoppedCard(q) : undefined;
    if (gaveUp) return { ...gaveUp, row: true, embed: 'question', bar: [gaveUp.press], ends: 'none' };
    if (q) {
      const asked = live?.outcome === 'waiting';
      if (runs?.more?.length) return { at: 'answer', pill: ['Needs you', 'ask'], say: `It waits on ${asksOf([q, ...runs.more])}.`, say2: `${asked ? 'The agent building it stopped to ask. ' : ''}It goes on when each one is done.`, embed: 'question', bar: retry, ends: 'none' };
      const title = titleOf(q);
      // The question is the card's sentence when it is one plain line; else its few words are, and it is read whole under them.
      const ask = q.step || q.start || (q.fields?.length && title) ? undefined : sentenceOf(q.text);
      return q.step
        ? { at: 'step', pill: ['Needs your step', 'ask'], say: title ?? `It needs ${(q.steps?.length ?? 1) > 1 ? `${num(q.steps!.length).toLowerCase()} things` : 'one thing'} only you can do.`, say2: asked ? 'The agent building it stopped to ask. It goes on when you are done.' : 'It goes on when you are done.', embed: 'question', bar: retry, ends: 'none' }
        : { at: 'answer', pill: ['Needs your answer', 'ask'], say: ask ?? title ?? 'It needs your answer.', asked: { ask: !!ask, why: !asked && !!q.why }, say2: asked ? 'The agent building it stopped to ask. It goes on when you pick.' : (q.why ?? 'It goes on when you answer.'), embed: 'question', note: q.choices.length && !q.fields?.length ? 'One press answers it.' : undefined, bar: retry, ends: 'none' };
    }
    // 2. An approval that waits on the reader, on its own card (VAN-0014 point 11).
    const [yes, ...more] = runs?.approvals ?? [];
    if (yes && !more.length) {
      // One approval is the card: its question is the sentence, who asks is under it, and its choices are the card's buttons.
      const ask = sentenceOf(yes.text);
      const because = yes.choices.find((x) => x.pick)?.because;
      return { at: 'approval', pill: ['Needs your approval', 'ask'], say: ask ?? yes.header, asked: { ask: !!ask, because: !!because, why: !because && !!yes.why }, say2: [because ?? yes.why, halts ? `Its agent has stopped, and ${halts}.` : ''].filter(Boolean).join(' '), embed: 'approvals', bar: [...retry, halts ? talk('plain') : undefined], ends: byClass };
    }
    if (yes) return { at: 'approval', pill: ['Needs your approval', 'ask'], say: `It waits on ${num(more.length + 1).toLowerCase()} approvals of yours.`, embed: 'approvals', bar: retry, ends: 'none' };
    // 2b. Its asker owes the team an answer, and no agent is on it: it waits on them (VAN-3155).
    const owes = m.desk && !working ? askedCard(m.desk, m.desk.who ?? m.asker ?? 'whoever asked') : undefined; if (owes) return owes;
    // 3. Its agent's try ended and needs a person.
    if (needs) {
      const lines = m.criteria?.rows ?? [];
      const met = lines.length ? `It met ${lines.filter((x) => x.met).length} of ${lines.length} Done when lines. ` : '';
      return { at: 'run-stopped', pill: ['Stopped', 'stop'], say: `The agent's ${nth(live.round)} try ${WORDS.ended[live.outcome!]}.`, say2: `${met}${live.retry === false ? "Trying again won't help. Change what you asked for, or withdraw it." : 'Try again, change what you asked for, or withdraw it.'}`, bar: retry, ends: 'done' };
    }
    // 4. The item above it waits on the reader.
    const up = m.partOf?.parent.asks ? m.partOf.parent : undefined;
    if (up) {
      const answers = up.asks === 'answer its question';
      return { at: 'parent', pill: [answers ? 'Needs your answer' : 'Needs you', 'ask'], say: answers ? 'The item above it waits on your answer.' : `The item above it waits on you to ${up.asks}.`, rows: [{ id: `up:${up.key}`, dot: 'ask', key: up.key, html: link(up.url, up.title), says: up.question ? `“${up.question}”` : `${up.state.text}.`, open: { href: up.url, label: answers ? `Answer on ${up.key}` : `Open ${up.key}`, tone: 'primary' } }], note: answers ? 'This item goes on once that is answered.' : 'This item goes on once that is done.', bar: [], ends: byClass };
    }
    // 5. Started work waits on steps that are the reader's, on other items.
    const steps = m.state.steps;
    if (steps?.length) return { at: 'go-steps', pill: ['Needs you', 'ask'], say: `It waits on you for ${steps.length === 1 ? 'one step' : `${num(steps.length).toLowerCase()} steps. Start at the top`}.`, rows: steps.map((x, i) => ({ id: `s:${x.key}`, dot: 'ask' as const, key: x.key, html: link(x.url, x.title), open: { href: x.url, label: `Open ${x.key}`, tone: i ? ('plain' as const) : ('primary' as const) } })), bar: [], ends: byClass };
    // 6. An open proposal: its owner answers on its changes.
    if (m.proposal?.open) return { at: 'proposal', pill: ['Needs your answer', 'ask'], say: m.proposal.ask, ...(m.proposal.reason ? { html2: m.proposal.reason.html } : {}), embed: 'proposal', note: m.proposal.cards.length > 1 ? 'Untick one to accept only some.' : undefined, bar: [{ kind: 'accept' }, ...moves.filter((o) => !o.done || o.way !== 'on').map((o) => mv(o, 'plain'))], ends: 'none' };
    // 7. What it was approved on changed (VAN-3111).
    if (m.stale && open) return { ...changedSays(m.stale, m.author), bar: m.author ? [{ kind: 'holds', read: m.stale.read }, mv(moves.find((o) => o.way === 'back' && o.to === 'shaping') ?? backMv, 'plain', 'Send it back to be shaped')] : [{ kind: 'watch' }], ends: byClass };
    // 8. Nothing can start the go that holds it.
    if (m.go?.stuck && !working) return { at: 'go-stuck', pill: ['Stopped', 'stop'], say: m.go.above ? `Nothing can start ${m.go.above.key}, the work it was started with.` : 'It was started, and nothing can start it.', say2: m.go.stuck.why, fixes: m.go.stuck.fixes, bar: [m.go.above ? { kind: 'link', href: m.go.above.url, label: `Open ${m.go.above.key}`, tone: 'primary' } : undefined, elsewhere], ends: byClass };
    // 8b. Its start waits for a yes from someone who may start builders here; whoever may starts it from here.
    if (m.go?.asks && open && !working) return { at: 'asks-start', pill: ['Waiting', 'plain'], say: 'It waits for a yes to start.', say2: `${cap(m.go.by)} asked for it. ${m.go.says}`, rows: m.cls === 'not-started' ? inWay(false) : [], bar: [m.ahead && !m.ahead.ask ? start('Start', 'primary') : undefined, elsewhere], ends: byClass };
    // 9. Sprout, working it for the reader, stopped to ask them in its conversation.
    if (m.waits && mine && (m.waits.sends.length || (mine.state === 'waiting' && m.waits.ask?.body.kind !== 'secret'))) {
      const n = m.waits.sends.length;
      const asked = m.waits.ask?.body.kind === 'plan' ? 'Sprout wrote a plan, and waits for your yes.' : 'Sprout stopped to ask you something.';
      return { at: 'sprout-waits', pill: ['Needs your answer', 'ask'], say: n ? (n === 1 ? 'It waits for your Send.' : `${num(n)} things wait for your Send.`) : asked, say2: n ? 'Nothing goes to anyone until you press Send.' : 'It goes on when you answer.', bar: [talk('plain')], ends: m.author ? 'done' : 'none' };
    }
    if (mine?.state === 'waiting') return { at: 'sprout-asks', row: worked, pill: ['Needs your answer', 'ask'], say: 'Sprout stopped to ask you something.', say2: 'It goes on when you answer in the conversation.', bar: [talk('primary')], ends: m.author ? 'done' : 'none' };
    // 9a. Its run waits for one of the reader's open conversations to rest.
    if (mine?.line) return { at: 'sprout-line', pill: ['In line', 'plain'], say: 'It waits for a free place.', say2: 'You have as many chats and runs open as you may. It goes on when one of them rests.', bar: [talk('plain')], ends: byClass };
    // 9b. A run works it now, or a part of it.
    const part = m.run?.live && m.run.live.key !== m.key ? m.run.live : undefined;
    // Its design waits on the reader's yes, which they give once the agent lets it go.
    const after = m.fenced?.approves ? ' You can approve the design when it stops.' : '';
    if (halts && floor && !part) {
      const reads = floor.person.id === m.reader;
      const by = agentSays(floor.agent.shown, reads);
      const at = floor.waits ? `, since ${since(floor.waits)}` : '';
      return { at: 'agent-waits', pill: reads ? ['Needs you', 'ask'] : ['Waiting', 'plain'], say: `Its agent has stopped, and ${halts.replace(/, since .*$/, '')}.`, say2: `${by}${at}. ${reads ? 'It goes on when you answer in its conversation.' : 'Nobody works on it until then.'}${m.fenced?.approves ? ' To approve the design first, stop the agent.' : ''}`, ...under, bar: m.author ? [talk(reads ? 'primary' : 'plain'), stop] : [{ kind: 'watch' }], ends: m.author ? 'done' : 'none' };
    }
    // An agent is on its way back to it, and nothing holds it yet: no start is offered beside the one that is coming, and a message that waits for a machine to be back is no work under way (VAN-5085).
    const returns = m.waking ? wakingCard(m.waking) : m.back?.soon ? backCard(m.back) : undefined;
    if (returns && (!floor || floor.state === 'stopped' || m.waking?.away) && !part && !m.fenced && !(live && live.outcome === null) && !(mine?.state === 'working' && !m.waking?.away)) return { ...returns, row: worked, bar: m.author ? [talk(m.waking ? 'primary' : 'plain')] : [{ kind: 'watch' }], ends: 'none' };
    // The reader's own builder at work: the card shows its steps as they come, and nothing on it waits for them, so nothing is its main button.
    if (mine?.state === 'working' && !part) {
      return { at: m.author ? 'building' : 'reading', pill: ['Building', 'work'], say: WORDS.on, say2: WORDS.away, live: { chat: mine.id }, ...under, bar: m.author ? [{ kind: 'talk', id: mine.id, label: WORDS.watch, tone: 'plain' }, stop && { ...stop, tone: 'ghost' }] : [{ kind: 'watch' }], ends: 'none' };
    }
    if (working || (part && !epic)) {
      const who = floor ? agentShort(floor.agent.shown) : undefined;
      const at = floor?.started ?? (live && live.outcome === null ? live.startedAt : undefined);
      const step = live && live.outcome === null && live.step ? ` Step ${live.steps}: ${live.step.replace(/[.\s]+$/, '')}.` : '';
      const own = !floor?.person.id || floor.person.id === m.reader;
      const building = m.cls === 'in-progress' || !!part;
      const done = m.run?.done ?? 0;
      const say = part && m.run ? `${done ? `${num(done)} of its ${m.run.total} parts ${done === 1 ? 'is' : 'are'} done. ` : ''}An agent is building ${done ? `the ${nth(done + 1)}` : `the first of its ${m.run.total} parts`}.` : building ? 'An agent is building it.' : 'An agent is working on it.';
      const left = m.run ? /^Likely (.+?) of agent time/.exec(m.run.left)?.[1] : undefined;
      const say2 = part
        ? `${part.shown ? `${agentSays(part.shown, part.shown.person?.id === m.reader)} is` : part.builder ? `${part.builder} is` : 'An agent is'} on ${part.key}${at ? `, since ${since(at)}` : ''}.${left ? ` About ${left} of agent time is left.` : ''}`
        : `${own ? (who ?? 'Its agent') : `For ${floor!.person.name}`}${at ? `, since ${since(at)}` : ''}.${m.author ? `${step}${after}` : ' You can read this item, not change it.'}`;
      return { at: part ? 'parts-building' : m.author ? 'building' : 'reading', pill: [building ? 'Building' : m.state.text, 'work'], say, say2, ...(part ? {} : under), bar: m.author ? [(part && rests ? undefined : talk('primary')) ?? (part?.url ? { kind: 'link', href: part.url, label: `Open ${part.key}`, tone: 'primary' } : undefined), stop] : [{ kind: 'watch' }], ends: m.author ? 'done' : 'none' };
    }
    // 9a. Its start is on its way, or could not open a builder: a press never reads as if nothing came of it.
    const begun = open && !m.locked ? startOn(m) : undefined;
    const coming = begun && startingLine(begun);
    const fell = begun?.step === 'failed';
    if (coming) return { at: fell ? 'start-failed' : 'starting', pill: fell ? ['Stopped', 'stop'] : ['Starting', 'work'], line: coming, say: `${startingWords(begun)}.`, bar: fell ? [start('Start again', 'primary'), elsewhere] : [], more: [sprout('ghost')], ends: byClass };
    // 10. Delivery failed on a stage's evidence and sent it back (VAN-3064).
    if (m.failed && open) return { at: 'release-failed', pill: ['Stopped', 'stop'], say: `It failed at ${m.failed.stage}, so it went back to ${m.state.text}.`, say2: `Failed at ${m.failed.stage}: ${m.failed.what.replace(/[.\s]+$/, '')}. It clears when a newer try at ${m.failed.stage} succeeds.`, bar: [m.failed.link ? { kind: 'link', href: m.failed.link, label: 'See what failed', tone: 'primary' } : undefined, talk('plain'), start('Start again', m.failed.link ? 'plain' : 'primary')], ends: byClass === 'both' ? 'done' : byClass };
    // 11. A go on an item above it holds it: it starts by itself.
    if (m.go?.above && open && !(m.ahead?.chain && m.cls === 'not-started')) return { at: 'in-line', pill: ['In line', 'work'], line: lineOf(m), say: m.go.move === 'person' || !onlyWork(m) ? 'It is in line. It starts by itself when its turn comes.' : `Nothing to do. It starts by itself ${startsAfter(m)}.`, rows: m.go.past ? [] : inWay(false), bar: [], more: [m.go.past ? undefined : skip], ends: byClass };
    // 12. What it waits on was set aside: it cannot be built as written.
    if (m.dropped?.length) return { at: 'blocked-dropped', pill: ['Blocked', 'stop'], say: 'What it waits on was set aside. It cannot be built as written.', rows: m.dropped.map((x) => ({ id: `x:${x.key}`, dot: 'plain' as const, key: x.key, html: link(x.url, x.title ?? x.key), says: `${cap(x.state)}${x.since ? ` ${on(x.since)}` : ''}.`, ...(x.url ? { open: { href: x.url, label: 'Open', tone: 'ghost' as const } } : {}) })), bar: [sprout('primary', 'Change its design'), mv(dropMv, 'plain')], ends: 'done' };
    // 13. Its asker's request is live: what they asked for stands beside what they got.
    if (m.got) return { at: 'got', pill: ['Shipped', 'ready'], say: 'What you asked for is live.', bar: [mv(backMv, 'plain', 'This is not what I meant')], ends: 'none' };
    // 14. It ended: shipped, done on a word, or dropped.
    const h = m.hero;
    // One piece of work says it in one line: what was met stands on its Done when, and a move back in the menu.
    if (h?.look === 'certified' && m.crossing) return { at: 'shipped', row: worked, pill: ['Done', 'done'], say: `${m.state.text} ${m.since}${h.commits ? `, in ${plural(h.commits, 'commit')}` : ''}.`, bar: [], ends: 'none' };
    if (h?.look === 'certified') return { at: 'shipped', row: worked, pill: ['Done', 'done'], say: h.head, say2: h.line, nums: h.facts, bar: [mv(backMv, 'ghost')], ends: 'none' };
    if (h?.look === 'word') return { at: 'word', row: worked, pill: ['Done', 'ready'], say: m.findProof ? 'Done, on your word.' : "Done, on someone's word.", say2: h.line, bar: [m.findProof ? { kind: 'proof', tone: 'primary' } : undefined, mv(backMv, 'ghost')], ends: 'none' };
    if (h?.look === 'unproven') {
      const by = m.sinceBy ? `${cap(you(m.sinceBy))} reported it done ${m.since === 'today' || m.since === 'yesterday' ? m.since : `on ${m.since}`}. ` : '';
      return h.ships
        ? { at: 'reported', row: worked, pill: ['Waiting', 'plain'], say: `${m.state.text}. It ships when its release lands.`, say2: `${by}Nothing for you to do.`, bar: [mv(backMv, 'ghost')], ends: 'none' }
        : { at: 'unproven', row: worked, pill: ['Waiting', 'plain'], say: h.head, say2: h.line, bar: [mv(backMv, 'ghost')], ends: 'none' };
    }
    if (h?.look === 'dropped') return { at: 'dropped', pill: [m.state.text, 'plain'], say: 'Not doing this.', say2: h.line, bar: [mv(backMv, 'plain')], ends: 'none' };
    if (!open) return { at: 'ended', row: worked, pill: [m.state.text, m.cls === 'done' ? 'done' : 'plain'], say: `${m.state.text}.`, say2: m.state.says, bar: [mv(backMv, m.cls === 'done' ? 'ghost' : 'plain')], ends: 'none' };
    // 15a. An epic: what its parts are doing, how many can start, and what the whole of it still needs (VAN-3181).
    const own = m.state.yours || !m.parts ? undefined : m.parts.rows.find((x) => x.cls !== 'done' && x.cls !== 'parked' && !!m.me && (x.holder ?? x.owner) === m.me);
    if (epic && !m.incoming && !m.shape && (m.author || !own)) {
      const s = splitSays(epic, { begun: m.cls === 'in-progress', queue: m.ahead?.queue?.why, asks: !!m.ahead?.ask });
      // With nothing moving and nothing to start, a decision the reader makes is answered here, as on any item it holds.
      if (s.starts || goesOn(epic) || !m.blockers?.steps[0]?.card)
        return { at: 'epic', pill: s.pill, say: s.say, say2: s.say2 ?? (m.blockers ? `About ${m.blockers.span} of agent time is left.` : undefined), note: press || !s.starts ? s.note : m.start?.says, last: epic.last, bar: m.author ? [s.starts ? start(`Start ${plural(s.starts, 'part')}`, 'primary') : undefined, s.starts ? elsewhere : undefined, rests ? talk('plain') : undefined, m.held ? { kind: 'let-go' } : undefined] : [{ kind: 'watch' }], ends: m.author && s.starts ? 'done' : 'none' };
    }
    // 15. A person works it.
    if (m.holders.length && m.cls === 'in-progress') {
      const day = `Since ${m.since}.`;
      if (m.held) return { at: 'mine', pill: ['Building', 'work'], say: `You are working on it${m.holders.length > 1 ? `, with ${plural(m.holders.length - 1, 'other')}` : ''}.`, say2: day, ...under, bar: [mv(doneMv, 'primary') ?? mv(onMv, 'primary'), { kind: 'let-go' }, start('Hand it to an agent', 'ghost')], ends: 'none' };
      const names = m.holders.map(you);
      return { at: 'theirs', pill: ['Building', 'work'], say: `${cap(names.join(' and '))} ${names.length > 1 ? 'are' : 'is'} working on it.`, say2: `${day}${m.author ? '' : ' You can read this item, not change it.'}`, ...under, bar: [{ kind: 'watch' }], ends: m.author ? 'done' : 'none' };
    }
    // 14b. A person works one of its parts. What is the reader's own to clear leads; else the way to the part does.
    const theirs = m.cls === 'in-progress' ? m.parts?.rows.find((x) => x.cls === 'in-progress' && x.holder) : undefined;
    if (theirs?.holder && m.parts) {
      const { done, total } = m.parts;
      const who = you(theirs.holder);
      const is = who === 'you' ? 'are' : 'is';
      const rows = m.blockers?.steps.length ? inWay(true) : [];
      const led = rows.find((r) => r.open?.tone === 'primary' || r.start?.tone === 'primary');
      const there: CardBtn | undefined = led?.open?.href === theirs.url ? undefined : { kind: 'link', href: theirs.url, label: `Open ${theirs.key}`, tone: led ? 'plain' : 'primary' };
      return { at: 'parts-theirs', pill: ['Building', 'work'], say: `${done ? `${num(done)} of its ${total} parts ${done === 1 ? 'is' : 'are'} done. ` : ''}${cap(who)} ${is} working on ${done ? 'another' : `one of its ${total} parts`}.`, say2: `${cap(who)} ${is} on ${theirs.key}.`, ...(rows.length ? { rows, note: under.note } : {}), bar: [there], ends: m.author ? 'done' : 'none' };
    }
    // 15c. Its agent waits on a yes or on other work, and comes back by itself: no Resume.
    if (m.back && !m.incoming && !m.shape && !(m.cls === 'not-started' && m.blockers?.steps.length)) {
      // What it waits on that nobody started keeps its row, so its start is never out of reach.
      const { press: yes, ...says } = backCard(m.back);
      return { ...says, row: true, ...(m.blockers?.steps.some((x) => x.start) ? under : {}), bar: [m.author ? yes ?? talk('plain') : { kind: 'watch' }], more: [m.author && yes ? talk('plain') : undefined], ends: byClass };
    }
    // 16. The reader's own Start run with Sprout rests between turns: nobody is on it, and Resume is its Start. Work with something in its way, a request, and a design keep their own cards.
    if (mine && rests && offers && !m.incoming && !m.shape && !(m.cls === 'not-started' && m.blockers?.steps.length)) {
      const last = mine.ended ? `Sprout’s last turn ended ${ended(mine.ended)}. ` : '';
      const left = m.builds && m.run ? m.run.next.length + m.run.more : 0;
      // With open parts a builder takes, Resume orders them as Start does; else it wakes the run where it rests.
      if (left && m.run) return { at: 'rests', row: worked, pill: ['Paused', 'plain'], say: `Paused. ${m.run.done ? `${m.run.done} of its ${m.run.total} parts ${m.run.done === 1 ? 'is' : 'are'} done` : `None of its ${m.run.total} parts is done`}, and nobody is on it now.`, say2: `${last}Resume runs its ${plural(left, 'open part')}.${m.run.free ? ` ${m.run.free} can start now.` : ''}`, bar: [start('Resume', 'primary'), talk('plain')], ends: m.author ? 'done' : 'none' };
      return { at: 'rests', row: worked, pill: ['Paused', 'plain'], say: 'Paused. Nobody is on it now.', say2: `${last}Resume tells that conversation to carry on.`, bar: [{ kind: 'start', label: 'Resume', tone: 'primary', waits: false, own: true }, talk('plain')], ends: m.author ? 'done' : 'none' };
    }
    // 15a2. A request its work carries: an action's run by its name, any other work by its key.
    if (m.behind && m.cls === 'in-progress') {
      const { key, text, href, stage } = m.behind;
      const say = stage ? 'The work it became carries it from here.' : `${key ?? 'Its action'} is running.`;
      const at = stage && key ? `${key}: ${text}. ` : '';
      return { at: 'on-work', pill: [m.state.text, 'work'], say, say2: `${at}This request is resolved when ${stage ? 'that is done' : 'it finishes'}.`, ...under, bar: [href ? { kind: 'link', href, label: stage ? `Open ${key}` : 'Open it in Orrery', tone: 'plain' } : undefined], ends: byClass };
    }
    // 15b. Started, and nobody is on it now.
    if (h?.look === 'paused') {
      const again = floor?.state === 'stopped' && floor.stop?.resumable && (!m.ahead?.ask || floor.person.id === m.reader) ? ({ kind: 'resume', run: floor.id, label: 'Start again', tone: 'primary' } as const) : start('Start again', 'primary');
      return { at: 'paused', row: worked, pill: ['Paused', 'plain'], say: 'Started, then paused. Nobody is on it now.', say2: `${h.line}${m.resume ? ` ${m.resume} can pick it up again.` : ''}`, ...under, bar: [again, elsewhere, again ? undefined : mv(onMv, 'primary')], ends: byClass };
    }
    // 16b. Its approvers have to say yes before the team may take it on (VAN-3155 point 8). The accept stays on the card, and its form says whose yes it lacks.
    if (m.approval) {
      const filed = m.asker ? ` Asked by ${you(m.asker)}, ${m.filed}.` : '';
      return { at: 'approval', pill: ['Waiting', 'plain'], say: 'It waits for approval.', say2: `${named(m.approval)}${filed}`, bar: moves.filter((o) => !o.done || o.way !== 'on').map((o) => mv(o, 'plain')), ends: 'none' };
    }
    // 17. A request the team did not file: the one place that asks whether to do it (VAN-3214).
    if (m.incoming) {
      const al = m.alignment?.stands ? m.alignment : undefined;
      const against = al?.verdict === 'against';
      const ons = moves.filter((o) => o.way === 'on' && !o.done);
      const asides = moves.filter((o) => o.way === 'aside');
      const no = asides.find((o) => o.to !== 'duplicate');
      const from = m.lane ? `from the ${m.lane} group` : 'from outside the team';
      const checked = !al && !m.weighs ? '' : al ? (against ? 'Checked against the program: it goes against one line.' : 'Checked against the program: it fits.') : 'Not checked against the program yet.';
      return { at: 'request', pill: ['New request', 'ask'], say: 'Should we do this?', say2: `${m.asker ? `Asked by ${you(m.asker)}, ${from}, ${m.filed}` : `Asked ${from}, ${m.filed}`}.${checked && ` ${checked}`}`, rows: against && al.line ? [{ id: 'line', dot: 'stop', html: al.line.html, says: 'The request goes against this line of the program.', open: { href: '#alignment', label: 'Read the check', tone: 'ghost' } }] : [], bar: against ? [mv(no, 'primary'), ...ons.map((o, i) => mv(o, 'plain', i ? undefined : `${label(o)} anyway`)), ...asides.filter((o) => o !== no).map((o) => mv(o, 'plain'))] : [...ons.map((o, i) => mv(o, i ? 'plain' : 'primary')), mv(no, 'plain'), ...asides.filter((o) => o !== no).map((o) => mv(o, 'plain'))], more: [m.weighs && !al ? sprout('ghost') : undefined], ends: 'none' };
    }
    // 18. Its design: what it still needs, or its approval (VAN-5043).
    const sh = m.shape;
    if (sh) {
      const approve = moves.find((o) => o.to === sh.to);
      const filed = m.asker ? `Filed by ${you(m.asker)}, ${m.filed}. ` : '';
      if (!sh.ready) return { at: 'shaping', pill: [m.state.text, 'plain'], say: 'It needs a design before it can be built.', say2: `${filed}It still needs ${sh.missing}.${m.sprout ? ` ${shapes(m.sprout.open)}` : ''}`, bar: [sprout('primary'), mv(approve, m.sprout ? 'plain' : 'primary', 'Approve to build')], ends: byClass };
      const lines = m.criteria?.rows.length ?? 0;
      const size = `${sh.by ? `Written by ${sh.by}. ` : ''}${lines ? `It has ${plural(lines, 'Done when line')}.` : ''}`.trim();
      if (approve) return { at: 'approve', pill: ['Needs your approval', 'ask'], say: 'The design is written. Approve it to build?', ...(size ? { say2: size } : {}), bar: [mv(approve, 'primary', 'Approve to build'), m.sendBack ? { kind: 'send-back', label: 'Send back' } : mv(backMv, 'plain'), sprout('ghost')], ends: byClass };
      return { at: 'design-waits', pill: ['Waiting', 'plain'], say: 'The design is written. It waits on its approval.', ...(size ? { say2: size } : {}), bar: [{ kind: 'watch' }, sprout('ghost')], ends: byClass };
    }
    // 19. The reader's own part of someone else's item.
    if (own && !m.author) {
      const when = own.when?.replace(/^By /, 'due ');
      return { at: 'your-part', pill: ['Needs you', 'ask'], say: 'Your part of it is yours to move.', ...(m.owner && m.owner !== m.me ? { say2: `The rest is with ${m.owner}.` } : {}), rows: [{ id: `p:${own.key}`, dot: own.cls === 'in-progress' ? 'work' : 'go', key: own.key, html: link(own.url, own.title), says: `${own.state}.${own.setsDate ? ` It sets the date${when ? `, ${when}` : ''}.` : when ? ` It is ${when}.` : ''}`, open: { href: own.url, label: `Open ${own.key}`, tone: 'primary' } }], bar: [], ends: 'none' };
    }
    // 19a. It is started, and only started work or a limit is ahead of it: it is in line, and leaving it alone is the right move. Behind work nobody started it would stay there, so that is blocked (20).
    const waitsWork = !!m.blockers?.steps.length && !m.go?.past;
    const heldBy = m.go?.past ? undefined : m.heldUp?.by;
    if (inLine(m) && m.cls === 'not-started' && m.go!.move !== 'person' && onlyWork(m) && !heldBy) {
      // A limit holds every start alike, so only work it waits on can be gone past.
      return { at: 'in-line', pill: ['In line', 'work'], line: lineOf(m), say: `Nothing to do. It starts by itself ${startsAfter(m)}.`, rows: waitsWork ? inWay(false) : [], bar: [], more: [waitsWork ? skip : undefined, sprout('ghost')], ends: byClass };
    }
    const behind = m.heldUp?.behind ? [heldWords(m.heldUp.behind)] : [];
    // 19b. It is in a plan nobody has run: running the plan is what puts it in line, so the plan leads.
    if (m.draftPlan && !standing(m) && offers && m.cls === 'not-started' && !m.task && onlyWork(m)) {
      const d = m.draftPlan;
      return { at: 'in-plan', pill: ['In a plan', 'plain'], line: { dot: 'plain', html: 'Its plan has not started', under: behind }, say: 'Its plan has not started.', bar: [{ kind: 'link', href: d.url, label: 'Open the plan', tone: 'primary' }, start(WORDS.alone, 'ghost', waitsWork, true), press ? undefined : elsewhere], more: [sprout('ghost')], ends: byClass };
    }
    // 20. Things have to finish before it can (VAN-0024): each a row, the root first.
    const sb = m.blockers;
    if (sb?.steps.length && m.cls === 'not-started') {
      const one = sb.steps[0]!;
      // The root is a decision the reader makes: it is answered here, and the rest waits under it.
      if (one.card) {
        const rest = inWay(false).slice(1);
        const ask = sentenceOf(one.card.text);
        return { at: 'decide', pill: ['Needs your answer', 'ask'], say: rest.length ? `A decision has to be made first. Then ${rest.length === 1 ? 'one more thing has' : `${num(rest.length).toLowerCase()} more things have`} to finish.` : 'A decision has to be made before this can start.', say2: `${ask ? `${ask} ` : ''}This work is built on the answer.`, asked: { ask: !!ask }, embed: 'ask', ask: one.card, rows: rest, note: one.card.choices.length ? `One press answers it.${rest.length ? '' : ' Then it is ready to start.'}` : undefined, bar: [], ends: 'none' };
      }
      const n = sb.steps.length;
      const btns = blockedBtns({ key: m.key, steps: sb.steps, ahead: m.ahead, press: offers && press, standing: standing(m) });
      // What a start does not bring in says where it stands: a person's step, or work the reader may not start.
      const stands = one.says && !(one.id.startsWith('w:') && (one.dot === 'work' || !!one.start || (!!one.key && m.ahead?.chain?.includes(one.key)))) ? [escapeHtml(named(one.says))] : [];
      const going = standing(m) && !m.ahead?.chain ? [...(heldBy ? [`Nobody started ${named(heldBy.join(' and '))}.`] : []), 'It is started, and goes on by itself when that is done.'] : [];
      return { at: 'blocked', pill: ['Blocked', 'blocked'], line: waitsLine(sb.steps, [...stands, ...going, ...(btns.bar.length ? knowLines(m.ahead) : [])]), say: n === 1 ? `One thing has to finish before this can.${one.dot === 'work' ? ' It is being built now.' : ''}` : `${num(n)} things have to finish before this can.`, rows: inWay(false), bar: btns.bar, more: [...btns.more, sprout('ghost')], ends: byClass };
    }
    // 20b. A request with nothing else to say is its desk's: reply, ask, or take it.
    if (m.desk) return deskCard(m, m.desk, moves.filter((o) => o.way === 'on' && !o.byHand).map((o) => mv(o, 'plain')));
    // 21. Nothing is in its way.
    if (inLine(m) && m.cls === 'not-started') return { at: 'in-line', pill: ['In line', 'work'], line: lineOf(m), say: 'It is in line. It starts by itself when its turn comes.', bar: [], more: [sprout('ghost')], ends: byClass };
    if (offers && m.cls === 'not-started' && !m.task) {
      // Its work is in already, so a start checks it first (tracking/landed.ts).
      const landed = !!m.ahead?.landed;
      const carries = m.run ? (m.run.whole ? `Start gives one builder its ${plural(m.run.next.length + m.run.more, 'open part')}.${m.run.free ? ` ${m.run.free} can start now.` : ''}` : (m.run.why ?? '')) : '';
      return { at: 'ready', pill: ['Ready', 'ready'], line: readyLine(m.ahead, carries, behind, m.criteria && { met: m.criteria.rows.filter((x) => x.met).length, of: m.criteria.rows.length }), say: landed ? LANDED : 'Ready to start.', ...(!press && m.start?.says ? { note: m.start.says } : {}), bar: [start(landed ? WORDS.check : 'Start', 'primary'), landed && press && !m.ahead?.ask ? { kind: 'start', label: WORDS.more, tone: 'ghost', waits: false, more: true, bare: true } : undefined, elsewhere], more: [sprout('ghost')], ends: byClass };
    }
    // 22. Someone else moves it next.
    if (m.mover && !m.state.yours) return { at: 'waiting', pill: ['Waiting', 'plain'], say: `${m.mover.name} ${m.mover.checks ? 'checks' : 'moves'} it next.`, say2: 'It is not your move. You will hear when it moves.', bar: [{ kind: 'watch' }, ...moves.filter((o) => o.way === 'on' && !o.done && !o.byHand).map((o) => mv(o, 'plain'))], ends: 'none' };
    // 23. Any other step of any work type: where it stands, and the moves its gate opens.
    const lead = m.state.lead ? moves.find((o) => o.to === m.state.lead) : onMv ?? (m.state.yours ? doneMv : undefined);
    const stands = /^(.+?[.!?])\s+(.*)$/.exec(m.state.says);
    return { at: 'step', pill: [m.state.text, m.cls === 'in-progress' ? 'work' : 'plain'], say: m.state.ask ?? stands?.[1] ?? m.state.says, ...(m.state.ask ? { say2: m.state.says } : stands?.[2] ? { say2: stands[2] } : {}), ...(!press && m.start?.says ? { note: m.start.says } : {}), bar: [mv(lead, m.state.yours || !m.mover ? 'primary' : 'plain'), ...moves.filter((o) => o !== lead && o.way === 'on' && !o.done && !o.byHand).map((o) => mv(o, 'plain')), start('Start', lead ? 'plain' : 'primary'), elsewhere, sprout(m.sprout?.lead && !lead ? 'primary' : 'ghost'), ...(m.cls === 'in-progress' ? moves.filter((o) => o.way === 'back').map((o) => mv(o, 'plain')) : [])], ends: lead === doneMv ? 'none' : byClass };
  })();

  const draft = m.desk ? deskFirst(folded, m.desk) : folded;
  // Place every move once: on the bar, at its end, or in the menu. One that takes the work by hand is last.
  // What a start should know stands on the card before the press (VAN-5084): the rows say it, and each way to start it is a button of its own.
  const starts = draft.bar.some((b) => !!b && b.kind === 'start' && !b.own && !b.now);
  const ahead = starts ? m.ahead : undefined;
  const bar = draft.bar.filter((b): b is CardBtn => !!b).flatMap((b): CardBtn[] => (ahead && b.kind === 'start' && !b.own && !b.now && !b.more ? [{ ...b, label: startLabel(b.label, ahead), waits: b.waits || ahead.warnings.length > 0 }, ...(ahead.after ? [{ kind: 'after' as const, label: ahead.after.label }] : [])] : [b]));
  // A slim card's line says what stands beside a start, so its rows are only what the line counts.
  const rows = [...(draft.rows ?? []), ...(draft.line ? [] : knowRows(ahead).filter((r) => !draft.rows?.some((x) => x.key === r.key)))];
  const primary = bar.findIndex((b) => 'tone' in b && b.tone === 'primary');
  // A row has room for its one main button: the rest stand in its menu, where a move and Watch already have a place.
  const one = draft.row ? bar.filter((_, i) => i === primary) : bar.map((b, i) => ('tone' in b && b.tone === 'primary' && i !== primary ? { ...b, tone: 'plain' as const } : b));
  const placed = new Set(one.flatMap((b) => (b.kind === 'move' ? [b.to] : [])));
  const ends = (!m.epic ? [] : draft.ends === 'both' ? [doneMv, dropMv] : draft.ends === 'done' ? [doneMv] : []).filter((o): o is MoveModel => !!o && !placed.has(o.to));
  const more = [...(draft.row ? bar.filter((b) => !one.includes(b) && !['move', 'watch', 'elsewhere', 'proof'].includes(b.kind)) : []), ...(draft.more ?? [])].filter((b): b is CardBtn => !!b);
  const rest = moves.filter((o) => !placed.has(o.to) && !ends.includes(o));
  return {
    at: draft.at,
    pill: { word: draft.pill[0], look: draft.pill[1] },
    ...(draft.line ? { line: draft.line } : {}),
    // A sentence names a person as the name they go by, never as their address (VAN-5010).
    say: named(draft.say),
    ...(draft.say2 ? { say2: named(draft.say2) } : {}),
    ...(draft.live ? { live: draft.live } : {}),
    ...(draft.row ? { row: true as const } : {}),
    ...(draft.html2 ? { html2: draft.html2 } : {}),
    rows: rows.map((r) => (r.says ? { ...r, says: named(r.says) } : r)),
    ...(draft.changes ? { changes: draft.changes } : {}),
    ...(draft.embed ? { embed: draft.embed } : {}),
    ...(draft.asked ? { asked: draft.asked } : {}),
    ...(draft.ask ? { ask: draft.ask } : {}),
    ...(draft.fixes?.length ? { fixes: draft.fixes } : {}),
    ...(draft.nums?.length ? { nums: draft.nums } : {}),
    ...(draft.note ? { note: draft.note } : {}),
    ...(draft.last?.length ? { last: draft.last } : {}),
    bar: one,
    more,
    // The one that ends an epic names it, so no one takes it for a part's.
    ends: ends.map((o) => ({ to: o.to, label: m.epic && o.done ? label(o).replace(/^(\w+) done$/, '$1 epic done') : label(o) })),
    menu: rest.filter((o) => !o.byHand).map((o) => o.to),
    hand: rest.filter((o) => o.byHand).map((o) => o.to),
    menuStart: offers && draft.at !== 'epic' && draft.at !== 'starting' && ![...one, ...more].some((b) => b.kind === 'start' || b.kind === 'later' || b.kind === 'elsewhere' || b.kind === 'resume'),
    menuPlaces: places && !one.some((b) => b.kind === 'elsewhere'),
    todo: named(todoOf(m, { at: draft.at, pill: { word: draft.pill[0], look: draft.pill[1] }, say: draft.say, rows, bar: one })),
  };
}

/**
 * Why open work the reader may change has no way forward on its card, or
 * nothing when it has one. The fold's own test walks every state with it,
 * so a rule added later that hides the way fails there, not on a person.
 */
export function stuck(m: ItemFacts, c: OneCard): string | undefined {
  if (m.cls === 'done' || m.cls === 'parked' || !m.author) return undefined;
  const reach = new Set([...c.bar.flatMap((b) => (b.kind === 'move' ? [b.to] : [])), ...c.ends.map((e) => e.to), ...c.menu, ...c.hand, ...(m.agents?.runs?.decides ?? [])]);
  const lost = m.state.moves.find((o) => !reach.has(o.to));
  if (lost) return `${lost.button} is a move the reader has and it is nowhere on the card`;
  const starts = [...c.bar, ...c.more].some((b) => b.kind === 'start' || b.kind === 'later' || b.kind === 'resume') || c.menuStart;
  if (m.builds && !worksNow(m) && !starts && c.at !== 'epic' && c.at !== 'starting') return 'a builder takes it and Start is not on the card';
  if (c.bar.filter((b) => 'tone' in b && b.tone === 'primary').length + c.rows.filter((r) => (r.start ?? r.open)?.tone === 'primary').length > 1) return 'the card has more than one main button';
  return undefined;
}
