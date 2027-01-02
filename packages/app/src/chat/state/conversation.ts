/**
 * A conversation as the chat holds it: one fold turns the hub's events, in
 * their order, into what the chat draws. Every event makes a new value and
 * leaves the last one whole, so a reader holding one never sees it change.
 */
import type { About, ActOutcome, Answer, Ask, ConversationEvent, ConversationState, ConversationSummary, Effort, EventBody, HeldAct, LimitStatus, MadeThing, PageRef, QueueWait, Rating, SproutAttachment, Todo, Tokens, ToolCard, ToolResult, ToolStep, TurnLimit, TurnMove, TurnOutcome } from '../../../../hub/src/sprout/contract.ts';
import type { FormCard, FormStand } from '../../../../hub/src/sprout/form-shape.ts';
import type { OfferCard, OfferEnd } from '../../../../hub/src/sprout/offer-shape.ts';
import type { Mark } from '../../../../hub/src/sprout/fact-marks.ts';
import type { GoPoints } from '../../../../hub/src/go/acts.ts';
import { personaLine, SPROUT_NAME, type NewsLine } from '../../../../hub/src/sprout/contract.ts';
import { foldCut, saysGoOn, type CutTurn } from '../../../../hub/src/sprout/cut.ts';
import { switchedLine } from '../model/switched.ts';
import { newsOfWords } from '../../../../hub/src/tracking/wake-words.ts';

/** What every row of the conversation carries: its own id, its place, and when. */
interface Placed {
  readonly id: string;
  readonly seq: number;
  readonly at: string;
}

/** One row of the conversation, in the order it happened. */
export type Entry =
  /** `news`: what the hub woke the conversation with, one line each. `fresh`: it began a new session, which sees nothing said before it. `resumes`: the person pressed Resume on that turn, and wrote nothing. `back`: the person may go back to before it. */
  | (Placed & { readonly kind: 'message'; readonly text: string; readonly page?: PageRef; readonly fresh?: true; readonly resumes?: string; readonly attachments?: readonly SproutAttachment[]; readonly points?: GoPoints; readonly back?: true; readonly hub?: true; readonly news?: readonly NewsLine[] })
  /** `marks`: where in its words a fact says what it rests on. */
  | (Placed & { readonly kind: 'text'; readonly turn: string; readonly text: string; readonly marks?: readonly Mark[] })
  | (Placed & { readonly kind: 'thinking'; readonly turn: string; readonly text: string })
  /** `live`: what the runtime's gate told of a slow call that shows on a live card (ORC-0085). */
  | (Placed & { readonly kind: 'tool'; readonly turn: string; readonly name: string; readonly input: unknown; readonly parent?: string; readonly live?: ToolLive; readonly ended?: { readonly at: string; readonly output: string; readonly error: boolean; readonly images?: readonly string[]; readonly made?: readonly MadeThing[] } })
  | (Placed & { readonly kind: 'ask'; readonly turn: string; readonly body: Ask; readonly answer?: Answer })
  /** An act that reaches other people, held for the person's Send; `settled` once they sent or cancelled it. */
  | (Placed & { readonly kind: 'act'; readonly turn: string; readonly tool: string; readonly body: HeldAct; readonly settled?: { readonly at: string; readonly outcome: ActOutcome; readonly text: string } })
  /** Work Sprout offers to hand to an agent of its own, held for the person's Start; `settled` once they answered it, or their order started it. */
  /** An Orrery action's form, where Sprout last added to it, and what came of it. */
  | (Placed & { readonly kind: 'form'; readonly turn: string; readonly card: FormCard; readonly stand?: FormStand })
  | (Placed & { readonly kind: 'offer'; readonly turn: string; readonly card: OfferCard; readonly settled?: OfferEnd })
  /** Sprout changed one of the person's Sprout cards because they asked (VAN-5096); `undone` once they took it back. */
  | (Placed & { readonly kind: 'tuned'; readonly turn: string; readonly card: string; readonly title: string; readonly version: number; readonly added: readonly string[]; readonly removed: readonly string[]; readonly undone?: true })
  /** What an admin had Sprout tell its person, on no turn of its own (VAN-5021 point 19). */
  | (Placed & { readonly kind: 'note'; readonly text: string; readonly link?: { readonly label: string; readonly href: string } })
  /** What the hub shows with no turn of its own: what shipped (VAN-5041 point 15). */
  | (Placed & { readonly kind: 'news'; readonly news: readonly NewsLine[] })
  /** `quiet`: the hub compacted it while it was quiet, before its cache ran out (VAN-5042 point 8). */
  | (Placed & { readonly kind: 'compacted'; readonly trigger: 'manual' | 'auto'; readonly before: number; readonly after?: number; readonly quiet?: true })
  /** The card the conversation was opened from, with what it showed (VAN-5039). */
  | (Placed & { readonly kind: 'about'; readonly about: About })
  /** In a chat from when the hub ran chats itself: its engine was replaced under the turn, and another copy went on with it. */
  | (Placed & { readonly kind: 'moved'; readonly turn: string; readonly why: TurnMove })
  /** The conversation is a copy of `from` up to here, and goes on from here on its own. */
  | (Placed & { readonly kind: 'forked'; readonly from: string; readonly title: string })
  /** The conversation follows another persona from here: the person picked it, or the one it followed could not be followed (VAN-5046). */
  | (Placed & { readonly kind: 'persona'; readonly line: string })
  /** What answers from here on another model or level than before: from which to which. */
  | (Placed & { readonly kind: 'switched'; readonly line: string });

export type EntryOf<K extends Entry['kind']> = Extract<Entry, { readonly kind: K }>;

/** A slow call's live card: how it reads, once the gate told it, each step its product told, with when, and every row its answer held. */
export interface ToolLive {
  readonly card?: ToolCard;
  /** When the gate began the call, as it told the card: later than the call's start when the call waited in line behind others. */
  readonly began?: string;
  readonly steps: readonly (ToolStep & { readonly at: string })[];
  readonly result?: ToolResult;
}

/** One answer Sprout gave, or is giving: its rows name it. */
/** What an ended turn read or found, how each key it named reads, and the keys whose cards show under its answer. */
export type TurnThings = Omit<Extract<EventBody, { kind: 'turn.things' }>, 'kind' | 'turn'>;

export interface Turn {
  readonly id: string;
  readonly seq: number;
  readonly model: string;
  /** The level its person had picked when its message went; none is the model's own. */
  readonly level?: Effort;
  readonly startedAt: string;
  readonly ended?: { readonly at: string; readonly outcome: TurnOutcome; readonly tokens: Tokens; readonly costUsd: number; readonly ms: number; readonly error?: string; readonly limit?: TurnLimit; readonly resumable?: true; readonly point?: string; readonly upkeep?: true };
  /** What the turn rested on and named, once the hub kept it (turn.things). */
  readonly things?: TurnThings;
  /** The person's thumb under its answer. */
  readonly rating?: Rating;
}

/** A message written while Sprout worked: it waits, and may still be edited or dropped. */
export interface Queued {
  readonly id: string;
  readonly text: string;
  readonly at: string;
  readonly page?: PageRef;
  /** It begins a new session when its turn takes it. */
  readonly fresh?: true;
  /** The files sent with it. */
  readonly attachments?: readonly SproutAttachment[];
  /** What a door outside the hub handed in with it. */
  readonly points?: GoPoints;
  /** The hub said it waits for a turn to start: every slot is taken, its person runs as many turns as one may, or holds as many conversations open on the shared host as one may. */
  readonly waits?: QueueWait;
}

/** A subagent or background task. */
export interface Task {
  readonly id: string;
  readonly description: string;
  readonly background: boolean;
  readonly startedAt: string;
  readonly call?: string;
  /** Opens a subagent's own conversation, where its host keeps it one. */
  readonly link?: string;
  readonly ended?: { readonly at: string; readonly status: 'completed' | 'failed' | 'stopped'; readonly summary: string };
}

export interface Conversation {
  /** The last event folded in. */
  readonly seq: number;
  readonly title: string;
  readonly state: ConversationState;
  readonly model: string;
  /** The level the person picked; none is the model's default. */
  readonly effort?: Effort;
  /** The level its events say was picked last, and the one its newest message went with: a pick holds from the next message. */
  readonly levels?: { readonly picked?: Effort; readonly sent?: Effort };
  /** The persona it follows; none before its first turn names one. */
  readonly persona?: string;
  readonly entries: readonly Entry[];
  readonly turns: readonly Turn[];
  readonly queue: readonly Queued[];
  readonly todos: readonly Todo[];
  readonly tasks: readonly Task[];
  /** Claude Code's guess at the next message, and the turn it follows. */
  readonly suggestion?: { readonly turn: string; readonly text: string; readonly seq: number };
  /** Where the session stands for the next message: after a turn's point, at none (its first message, and when absent), or unknown (null), when the next message cannot be gone back to. */
  readonly session?: { readonly point: string | null } | null;
  /** The machine the conversation waits on now (ORC-0077): it runs there, and the hub cannot reach the machine. */
  readonly waitsOn?: string;
  /** Why the machine it waits on takes nothing, where the machine says so. */
  readonly waitsWhy?: string;
  /** Where the conversation opens now (ORC-0077): the shared host's sandbox, or a machine of its person's. Its agent has not begun. */
  readonly opening?: string;
  /** The turn a limit cut short, which waits for its person through whatever comes after it (cut.ts). */
  readonly cut?: CutTurn;
  /** The model's usage limits as last told. */
  readonly limits?: { readonly status: LimitStatus; readonly window?: string; readonly used?: number; readonly resetsAt?: string; readonly seq: number };
  /** What the gate told of calls whose start has not come yet, by call: the gate and the engine tell the hub apart, so either may come first. */
  readonly early?: Readonly<Record<string, ToolLive>>;
}

/** A conversation before its first event; what its summary says stands until the events say otherwise. */
export function emptyConversation(summary?: Pick<ConversationSummary, 'title' | 'state' | 'model' | 'effort' | 'persona'>): Conversation {
  return { seq: 0, title: summary?.title ?? '', state: summary?.state ?? 'done', model: summary?.model ?? '', ...(summary?.effort ? { effort: summary.effort } : {}), ...(summary?.persona ? { persona: summary.persona } : {}), entries: [], turns: [], queue: [], todos: [], tasks: [] };
}

/** The list with its last item that passes `is` swapped for what `change` makes of it; the same list when none passes. */
function swapLast<T>(list: readonly T[], is: (item: T) => boolean, change: (item: T) => T): readonly T[] {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i] as T;
    if (!is(item)) continue;
    const next = list.slice();
    next[i] = change(item);
    return next;
  }
  return list;
}

/** More of an answer's text or thinking: onto the part it belongs to, or a new part at the end. */
function grow(entries: readonly Entry[], kind: 'text' | 'thinking', e: ConversationEvent & { readonly turn: string; readonly block: number; readonly delta: string; readonly marks?: readonly Mark[] }): readonly Entry[] {
  const id = `${e.turn}:${e.block}`;
  const at = entries.findLastIndex((x) => x.kind === kind && (x.id === id || x.id.startsWith(`${id}:`)));
  // A message steered into the turn ends the block before it: what the agent writes after it reads below it.
  const crossed = at >= 0 && entries.slice(at + 1).some((x) => x.kind === 'message');
  if (at < 0 || crossed) return [...entries, { kind, id: at < 0 ? id : `${id}:${e.seq}`, seq: e.seq, at: e.at, turn: e.turn, text: e.delta, ...(e.marks ? { marks: e.marks } : {}) }];
  const next = entries.slice();
  const x = entries[at] as EntryOf<'text' | 'thinking'>;
  const marks = e.marks?.map((m) => ({ ...m, at: m.at + x.text.length }));
  next[at] = { ...x, text: x.text + e.delta, ...(marks ? { marks: [...((x.kind === 'text' && x.marks) || []), ...marks] } : {}) };
  return next;
}

/** The rows once a turn begins: one on another model or level than the last that named its own is marked, over the message it answers. */
function switched(c: Conversation, turn: Turn): readonly Entry[] {
  const line = switchedLine(c.turns.findLast((t) => t.model !== ''), turn);
  if (line === undefined) return c.entries;
  const ahead = c.entries.findLastIndex((x) => 'turn' in x) + 1;
  const asked = c.entries.findIndex((x, i) => i >= ahead && x.kind === 'message');
  const over = asked < 0 ? c.entries.length : asked;
  return [...c.entries.slice(0, over), { kind: 'switched', id: `switched:${turn.id}`, seq: c.entries[over]?.seq ?? turn.seq, at: turn.startedAt, line }, ...c.entries.slice(over)];
}

/** The turns, none of which can be forked any more: the session they ran in is gone. */
const pointless = (turns: readonly Turn[]): readonly Turn[] =>
  turns.some((t) => t.ended?.point)
    ? turns.map((t) => {
        if (!t.ended?.point) return t;
        const { point: _point, ...ended } = t.ended;
        return { ...t, ended };
      })
    : turns;

/** The entry, no longer one the person may go back to before. */
const closed = (x: Entry): Entry => {
  if (x.kind !== 'message' || !x.back) return x;
  const { back: _back, ...rest } = x;
  return rest;
};

/** The conversation gone back to before one of its messages: it, and all after it, leave. */
function rewound(c: Conversation, message: string, point: string | null): Omit<Conversation, 'seq'> {
  const from = c.entries.find((x) => x.kind === 'message' && x.id === message);
  if (!from) return c;
  const { suggestion: _suggestion, ...rest } = c;
  return { ...rest, entries: c.entries.filter((x) => x.seq < from.seq), turns: point === null ? pointless(c.turns.filter((t) => t.seq < from.seq)) : c.turns.filter((t) => t.seq < from.seq), tasks: c.tasks.filter((t) => t.startedAt < from.at), todos: [], session: { point } };
}

const without = <T extends { readonly id: string }>(list: readonly T[], id: string): readonly T[] => (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : list);

/** The conversation after one more event. An event at or before the place it holds changes nothing, so a stream that repeats one is safe. */
export function fold(c: Conversation, e: ConversationEvent): Conversation {
  if (e.seq <= c.seq) return c;
  const { cut: held, ...next } = folded(c, e);
  const cut = foldCut(held, e, (message) => c.entries.find((x) => x.kind === 'message' && x.id === message)?.seq);
  return cut ? { ...next, cut } : next;
}

function folded(c: Conversation, e: ConversationEvent): Conversation {
  const at = { seq: e.seq };
  switch (e.kind) {
    case 'sent': {
      // A message after `/clear` begins a session: the turns before it ran in one that is gone.
      const turns = e.fresh ? pointless(c.turns) : c.turns;
      const back = !e.fresh && !e.resumes && c.session !== null;
      // A wake from before its message carried its lines is read back from its words.
      const news = e.hub ? (e.news ?? newsOfWords(e.text)) : undefined;
      const picked = c.levels?.picked;
      return { ...c, ...at, turns, levels: picked ? { picked, sent: picked } : {}, ...(e.fresh ? { session: { point: null } } : {}), queue: without(c.queue, e.id), entries: [...c.entries, { kind: 'message', id: e.id, seq: e.seq, at: e.at, text: e.text, ...(e.page ? { page: e.page } : {}), ...(e.fresh ? { fresh: true } : {}), ...(e.resumes ? { resumes: e.resumes } : {}), ...(e.attachments?.length ? { attachments: e.attachments } : {}), ...(e.points ? { points: e.points } : {}), ...(back ? { back: true } : {}), ...(e.hub ? { hub: true } : {}), ...(news ? { news } : {}) }] };
    }
    case 'queued':
      // What the hub sends on its own waits unseen: the person never wrote it.
      if (e.hub) return { ...c, ...at };
      return { ...c, ...at, queue: [...without(c.queue, e.id), { id: e.id, text: e.text, at: e.at, ...(e.page ? { page: e.page } : {}), ...(e.fresh ? { fresh: true } : {}), ...(e.attachments?.length ? { attachments: e.attachments } : {}), ...(e.points ? { points: e.points } : {}) }] };
    case 'queue.edited':
      return { ...c, ...at, queue: swapLast(c.queue, (q) => q.id === e.id, (q) => ({ ...q, text: e.text })) };
    case 'queue.dropped':
      return { ...c, ...at, queue: without(c.queue, e.id) };
    case 'queue.ahead': {
      const ahead = c.queue.find((q) => q.id === e.id);
      return ahead ? { ...c, ...at, queue: [ahead, ...without(c.queue, e.id)] } : { ...c, ...at };
    }
    case 'queue.waiting':
      return { ...c, ...at, queue: swapLast(c.queue, (q) => q.id === e.id, (q) => ({ ...q, waits: e.why })) };
    case 'turn.started': {
      const level = c.levels?.sent;
      const turn: Turn = { id: e.turn, seq: e.seq, model: e.model, ...(level ? { level } : {}), startedAt: e.at };
      return { ...c, ...at, turns: [...c.turns, turn], entries: switched(c, turn) };
    }
    case 'text':
    case 'thinking':
      return { ...c, ...at, entries: grow(c.entries, e.kind, e) };
    case 'tool.started': {
      const { [e.call]: live, ...early } = c.early ?? {};
      return { ...c, ...at, ...(live ? { early } : {}), entries: [...c.entries, { kind: 'tool', id: e.call, seq: e.seq, at: e.at, turn: e.turn, name: e.name, input: e.input, ...(e.parent ? { parent: e.parent } : {}), ...(live ? { live } : {}) }] };
    }
    case 'tool.progress': {
      const told = (live: ToolLive | undefined): ToolLive => ({
        ...(e.card ? { card: e.card, began: e.at } : live?.card ? { card: live.card, ...(live.began ? { began: live.began } : {}) } : {}),
        steps: e.step ? [...(live?.steps ?? []), { ...e.step, at: e.at }] : (live?.steps ?? []),
        ...(e.result ? { result: e.result } : live?.result ? { result: live.result } : {}),
      });
      const known = c.entries.some((x) => x.kind === 'tool' && x.id === e.call);
      if (!known) return { ...c, ...at, early: { ...c.early, [e.call]: told(c.early?.[e.call]) } };
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'tool' && x.id === e.call, (x) => ({ ...(x as EntryOf<'tool'>), live: told((x as EntryOf<'tool'>).live) })) };
    }
    case 'tool.ended':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'tool' && x.id === e.call, (x) => ({ ...(x as EntryOf<'tool'>), ...(e.input !== undefined ? { input: e.input } : {}), ended: { at: e.at, output: e.output, error: e.error, ...(e.images ? { images: e.images } : {}), ...(e.made ? { made: e.made } : {}) } })) };
    case 'ask':
      return { ...c, ...at, entries: [...c.entries, { kind: 'ask', id: e.ask, seq: e.seq, at: e.at, turn: e.turn, body: e.body }] };
    case 'ask.answered':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'ask' && x.id === e.ask, (x) => ({ ...(x as EntryOf<'ask'>), answer: e.answer })) };
    case 'act.held':
      return { ...c, ...at, entries: [...c.entries, { kind: 'act', id: e.act, seq: e.seq, at: e.at, turn: e.turn, tool: e.tool, body: e.body }] };
    case 'act.settled':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'act' && x.id === e.act, (x) => ({ ...(x as EntryOf<'act'>), settled: { at: e.at, outcome: e.outcome, text: e.text } })) };
    case 'offer':
      return { ...c, ...at, entries: [...c.entries, { kind: 'offer', id: e.offer, seq: e.seq, at: e.at, turn: e.turn, card: e.card }] };
    case 'offer.settled':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'offer' && x.id === e.offer, (x) => ({ ...(x as EntryOf<'offer'>), settled: e.end })) };
    case 'form': {
      const entry: EntryOf<'form'> = { kind: 'form', id: e.form, seq: e.seq, at: e.at, turn: e.turn, card: e.card };
      // Added to in the turn that showed it, it stays where it is; in a later one it comes down to that turn.
      const here = c.entries.some((x) => x.kind === 'form' && x.id === e.form && x.turn === e.turn);
      return { ...c, ...at, entries: here ? swapLast(c.entries, (x) => x.kind === 'form' && x.id === e.form, () => entry) : [...c.entries.filter((x) => !(x.kind === 'form' && x.id === e.form)), entry] };
    }
    case 'form.moved':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'form' && x.id === e.form, (x) => ({ ...(x as EntryOf<'form'>), stand: e.stand })) };
    case 'note':
      return { ...c, ...at, entries: [...c.entries, { kind: 'note', id: `note:${e.id}`, seq: e.seq, at: e.at, text: e.text, ...(e.link ? { link: e.link } : {}) }] };
    case 'news':
      return { ...c, ...at, entries: [...c.entries, { kind: 'news', id: e.id, seq: e.seq, at: e.at, news: e.news }] };
    case 'tuned':
      return { ...c, ...at, entries: [...c.entries, { kind: 'tuned', id: `tuned:${e.version}`, seq: e.seq, at: e.at, turn: e.turn, card: e.card, title: e.title, version: e.version, added: e.added, removed: e.removed }] };
    case 'tuned.undone':
      return { ...c, ...at, entries: swapLast(c.entries, (x) => x.kind === 'tuned' && x.version === e.version, (x) => ({ ...(x as EntryOf<'tuned'>), undone: true })) };
    case 'todos':
      return { ...c, ...at, todos: e.todos };
    case 'turn.things':
      return { ...c, ...at, turns: swapLast(c.turns, (t) => t.id === e.turn, (t) => ({ ...t, things: { sources: e.sources, links: e.links, asks: e.asks, ...(e.marks ? { marks: e.marks } : {}) } })) };
    case 'rated':
      return { ...c, ...at, turns: swapLast(c.turns, (t) => t.id === e.turn, ({ rating: _was, ...t }) => ({ ...t, ...(e.rating ? { rating: e.rating } : {}) })) };
    case 'task.started':
      return { ...c, ...at, tasks: [...without(c.tasks, e.task), { id: e.task, description: e.description, background: e.background, startedAt: e.at, ...(e.call ? { call: e.call } : {}), ...(e.link ? { link: e.link } : {}) }] };
    case 'task.ended':
      return { ...c, ...at, tasks: swapLast(c.tasks, (t) => t.id === e.task, (t) => ({ ...t, ended: { at: e.at, status: e.status, summary: e.summary } })) };
    case 'compacted': {
      const asked = c.entries.findLast((x) => x.kind === 'message');
      const quiet = asked?.kind === 'message' && asked.hub === true;
      return { ...c, ...at, entries: [...c.entries, { kind: 'compacted', id: `compacted:${e.seq}`, seq: e.seq, at: e.at, trigger: e.trigger, before: e.before, ...(e.after === undefined ? {} : { after: e.after }), ...(quiet ? { quiet: true } : {}) }] };
    }
    case 'turn.moved':
      return { ...c, ...at, entries: [...c.entries, { kind: 'moved', id: `moved:${e.seq}`, seq: e.seq, at: e.at, turn: e.turn, why: e.why }] };
    case 'turn.ended':
      return { ...c, ...at, session: e.point ? { point: e.point } : null, turns: swapLast(c.turns, (t) => t.id === e.turn, (t) => ({ ...t, ended: { at: e.at, outcome: e.outcome, tokens: e.tokens, costUsd: e.costUsd, ms: e.ms, ...(e.error ? { error: e.error } : {}), ...(e.limit ? { limit: e.limit } : {}), ...(e.resumable ? { resumable: true } : {}), ...(e.point ? { point: e.point } : {}), ...(e.upkeep ? { upkeep: true } : {}) } })) };
    case 'rewound':
      return { ...rewound(c, e.message, e.point), ...at };
    case 'forked':
      // The copy's turns ran in the session it came from: none of them is gone back to, or forked again, here.
      return { ...c, ...at, session: null, turns: pointless(c.turns), entries: [...c.entries.map(closed), { kind: 'forked', id: `forked:${e.seq}`, seq: e.seq, at: e.at, from: e.from, title: e.title }] };
    case 'turn.grew':
    case 'resume.set':
    case 'resume.dropped':
      return { ...c, ...at };
    case 'state':
      return { ...c, ...at, state: e.state };
    case 'host': {
      const { waitsOn: _was, waitsWhy: _why, ...rest } = c;
      return { ...rest, ...at, ...(e.waits ? { waitsOn: e.machine, ...(e.why ? { waitsWhy: e.why } : {}) } : {}) };
    }
    case 'opening': {
      const { opening: _was, ...rest } = c;
      return { ...rest, ...at, ...(e.on !== null ? { opening: e.on } : {}) };
    }
    case 'model':
      return { ...c, ...at, model: e.model };
    case 'persona': {
      const { persona: _was, ...rest } = c;
      const next = { ...rest, ...at, ...(e.persona ? { persona: e.persona } : {}) };
      // The first persona a conversation follows is where it began: only a change says so.
      if (!e.fell && (c.persona === undefined || c.persona === e.persona)) return next;
      return { ...next, entries: [...c.entries, { kind: 'persona', id: `persona:${e.seq}`, seq: e.seq, at: e.at, line: personaLine(e.persona, e.fell) }] };
    }
    case 'effort': {
      const { effort: _was, ...rest } = c;
      const sent = c.levels?.sent;
      return { ...rest, ...at, ...(e.effort ? { effort: e.effort } : {}), levels: { ...(e.effort ? { picked: e.effort } : {}), ...(sent ? { sent } : {}) } };
    }
    case 'titled':
      return { ...c, ...at, title: e.title };
    // Its place in the list, which the list says.
    case 'space':
      return { ...c, ...at };
    case 'about':
      return { ...c, ...at, entries: [...c.entries, { kind: 'about', id: `about:${e.seq}`, seq: e.seq, at: e.at, about: e.about }] };
    case 'suggestion':
      return { ...c, ...at, suggestion: { turn: e.turn, text: e.text, seq: e.seq } };
    case 'limits':
      return { ...c, ...at, limits: { status: e.status, seq: e.seq, ...(e.window ? { window: e.window } : {}), ...(e.used !== undefined ? { used: e.used } : {}), ...(e.resetsAt ? { resetsAt: e.resetsAt } : {}) } };
  }
}

/**
 * The suggested next message while the turn it follows is the last, ended
 * well, and nothing was sent or queued since: a newer message makes it stale.
 */
export function offeredSuggestion(c: Conversation): { readonly turn: string; readonly text: string } | undefined {
  const s = c.suggestion;
  const last = c.turns[c.turns.length - 1];
  if (!s || last?.id !== s.turn || last.ended?.outcome !== 'done' || c.queue.length) return undefined;
  return c.entries.some((x) => x.kind === 'message' && x.seq > s.seq) ? undefined : { turn: s.turn, text: s.text };
}

/** The turn Sprout is in now, if it is in one. */
export function openTurn(c: Conversation): Turn | undefined {
  const last = c.turns[c.turns.length - 1];
  return last && !last.ended ? last : undefined;
}

/** Whether nothing stands in the way of a turn: Sprout rests, and no message waits. */
export const rests = (c: Conversation): boolean => c.state !== 'working' && c.queue.length === 0;

/** Whether Resume can go on with the last turn: it was cut short, nothing came after it, and its person did not put it away. */
export function canResume(c: Conversation | undefined): boolean {
  const last = c?.turns[c.turns.length - 1];
  return c !== undefined && rests(c) && last?.ended?.resumable === true && (last.ended.limit === undefined || c.cut?.turn === last.id);
}

/** The message the cut turn worked on, once its person said something after it; one that told Sprout to go on names the message before it. */
export function cutAsk(c: Conversation): string | undefined {
  const { cut } = c;
  const said = c.entries.filter((x): x is EntryOf<'message'> => x.kind === 'message' && !x.hub);
  if (!cut || !said.some((x) => x.seq > cut.seq)) return undefined;
  const started = c.turns.find((t) => t.id === cut.turn)?.seq ?? cut.seq;
  return said.findLast((x) => x.seq < started && !saysGoOn(x.text))?.text;
}

/** What Sprout waits on the person for now: its last ask, while unanswered and the conversation waits. */
export function openAsk(c: Conversation | undefined): EntryOf<'ask'> | undefined {
  if (c?.state !== 'waiting') return undefined;
  const last = c.entries.findLast((e): e is EntryOf<'ask'> => e.kind === 'ask');
  return last && last.answer === undefined ? last : undefined;
}

/** Why the last turn failed, in the hub's words, while nothing came after it. */
export function lastFailure(c: Conversation, agent: string = SPROUT_NAME): string | undefined {
  const last = c.turns[c.turns.length - 1];
  // The hub's own work on a quiet conversation is nothing its person asked for.
  return last?.ended?.outcome === 'failed' && !last.ended.upkeep ? (last.ended.error === undefined ? `${agent} could not finish its answer.` : readableError(last.ended.error)) : undefined;
}

/** A model's error, as T3's error banner reads it: the message inside a JSON error body, else the words as they came. */
export function readableError(error: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(error);
  } catch {
    return error;
  }
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) return error;
  const nested = payload.error;
  if (typeof nested !== 'object' || nested === null || !('message' in nested)) return error;
  return typeof nested.message === 'string' && nested.message.trim().length > 0 ? nested.message : error;
}
