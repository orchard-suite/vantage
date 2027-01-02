/**
 * The host contract (ORC-0077 point 3): what the hub says to a host that
 * runs agent conversations, and what a host says back. A host is a Graft
 * sandbox, a person's own machine, or an agent app behind an adapter; the
 * hub speaks to each the same way. `docs/host-contract.md` is the contract
 * in words, and the suite beside this file holds a host to it.
 *
 * A frame is one JSON object on one line. The hub sends commands. A host
 * answers each with a reply, and sends what its conversations do as
 * numbered events. The hub and a host both import this file, so it imports
 * only the shapes beside it (room.ts) and checks its own.
 */
import { roomOf, type RoomFrame } from './room.ts';
export * from './room.ts';

/**
 * The contract's number, which a host says in its hello. It moves only on a
 * break no host could pass over. A hub never refuses a host for its number:
 * what a host can do it names in `can`, and each side passes over what it
 * does not know, so a hub and a host of different releases still run a
 * conversation together.
 */
export const HOST_CONTRACT = 1;

/**
 * What a host may name in its hello that it can do, beyond the verbs every
 * host does. The hub asks a host only for what it named.
 * `files`: a send names files the person attached (`HostFile`).
 * `limits`: a send says what its turn may spend.
 * `rewind`: a resume goes on from a point of the session, or a turn cut short goes on.
 * `fork`: a resume goes on from another conversation's session, as a side conversation.
 * `grow`: a send's limits may name a bigger budget (`limits.more`), which the host moves the turn to by itself when it nears a limit and still gets somewhere.
 * `secrets`: the agent asks its person for a secret on a card.
 * `model`, `effort`, `persona`: the picks a conversation takes before its first message. A start or a resume on a person's machine names the first two, and the host runs that model, never another in its place.
 * `switch`: a send says what its turn runs on (`runs`), so a conversation moves to another model or level between two turns, in the session it has.
 * `worktree`: a start or a resume names the repository the conversation builds in (`repository`), and the host runs it in a worktree of that repository made for it alone.
 * `stack`: a start or a resume may carry the words the conversation reads (`stack`), whole: the host puts them after its agent's own, and keeps its person's own instruction files out of the session.
 * `names`: a start or a resume says which mark leads the conversation's name (`mark`), a `rename` changes either, and the host tells a name its person gave it there (`NamedFrame`).
 * `hold`: a send keeps its conversation in its person's list on the host until the hub settles it (`settle`), and a turn that ends says whether work it left goes on (`running`).
 */
export type Ability = 'files' | 'limits' | 'rewind' | 'fork' | 'grow' | 'secrets' | 'model' | 'effort' | 'switch' | 'persona' | 'worktree' | 'hold' | 'names' | 'stack';

export const ABILITIES: readonly Ability[] = ['files', 'limits', 'rewind', 'fork', 'grow', 'secrets', 'model', 'effort', 'switch', 'persona', 'worktree', 'hold', 'names', 'stack'];

/**
 * Why a host refuses a command.
 * `not-yours`: the conversation runs for a person this host does not run for.
 * `no-conversation`: the conversation is not open on this host.
 * `no-session`: the host does not hold the session a resume names.
 * `busy`: a turn of the conversation runs already.
 * `no-turn`: a steer names a turn that is not running: it ended, or never began. An answer names a call no question waits on.
 * `cannot`: the host has no way to do this verb, and said so in its hello.
 * `failed`: a start or a resume could not open the conversation: what runs it, such as its sandbox, did not start.
 * `bad-frame`: the frame is not a command of this contract.
 */
export type Refusal = 'not-yours' | 'no-conversation' | 'no-session' | 'busy' | 'no-turn' | 'cannot' | 'failed' | 'bad-frame';

export const REFUSALS: readonly Refusal[] = ['not-yours', 'no-conversation', 'no-session', 'busy', 'no-turn', 'cannot', 'failed', 'bad-frame'];

interface Named {
  /** The command's own id: its reply names it. */
  readonly id: string;
  /** The conversation, by the id the hub keeps it under. */
  readonly conversation: string;
}

interface Opens extends Named {
  /** Who the conversation runs for, by sign-in address. A host runs only its own person's. */
  readonly person: string;
  /** What the conversation is called where its person sees it on the host. */
  readonly name: string;
  /** The emoji that leads its name there, to a host that named `names`: what kind of conversation it is, as its person's list on the hub shows it. */
  readonly mark?: string;
  /** The agent template it runs on, by name, where the host runs more than one: the shared host. A host that runs one agent leaves it be. */
  readonly template?: string;
  /** The repository the conversation builds in, as `host/owner/name`, to a host that named `worktree`: the host runs it in a worktree of its own, cut from the default branch as the forge holds it, and keeps that worktree for a resume. A host that holds no copy of the repository runs the conversation where it runs any other. */
  readonly repository?: string;
  /** The model the conversation runs on, to a person's machine that named `model`: an id, or a family's name for its newest, as `opus` is. The shared host reads it back from the hub. A host that cannot run it refuses the start with why, and never runs another. */
  readonly model?: string;
  /** How hard that model thinks, to a person's machine that named `effort`; none is the model's own. */
  readonly effort?: string;
  /** Every instruction the conversation reads, as one text, to a person's machine that named `stack`: an item's builder's, which hold none of its person's words, or their chief of staff's. The host puts them after its agent's own words and keeps its person's own instruction files out of the session, on a resume too. None for any other conversation, which reads what its person's own sessions there do. The shared host reads its own back from the hub. */
  readonly stack?: string;
}

/** What the hub says to a host. */
export type Command =
  /** Opens a conversation in a new session. One that is open already answers as it stands. */
  | (Opens & { readonly do: 'start' })
  /** Opens a conversation in a session the host kept: it goes on knowing what was said, or, to a host that named `rewind`, from an earlier point of it, or of another conversation's, to one that named `fork`. */
  | (Opens & { readonly do: 'resume'; readonly session: string; readonly from?: ResumeFrom })
  /** One message of the person's, which begins the turn the hub named, with the files it carries, to a host that named `files`, and what its turn may take, to one that named `limits`. `runs`, to one that named `switch`, is what the turn runs on: the host moves the session there first, and what the session left running goes on. A turn that cannot run on it fails with why. Refused while a turn runs: the hub keeps the line. With `hold`, to a host that named it, the conversation stays in its person's list on the host while it rests, until a `settle`: the hub knows what it waits for, and the host does not. */
  | (Named & { readonly do: 'send'; readonly turn: string; readonly message: string; readonly words: string; readonly files?: readonly HostFile[]; readonly limits?: TurnLimits; readonly runs?: TurnRuns; readonly hold?: true })
  /** One message of the person's into the turn under way, which the agent reads as an instruction between its steps (ORC-0077 point 12). Refused as `no-turn` when that turn is not running. */
  | (Named & { readonly do: 'steer'; readonly turn: string; readonly message: string; readonly words: string })
  /** The person's answer to the question the agent asked in `call` (an `asked` event): the turn goes on with it. Refused as `no-turn` when no question waits on that call. */
  | (Named & { readonly do: 'answer'; readonly call: string; readonly answer: HostAnswer })
  /** Stops the turn under way. The session stays open. */
  | (Named & { readonly do: 'interrupt' })
  /** Sends again every event after `after`, then goes on live: how a hub that lost its line catches up. */
  | (Named & { readonly do: 'stream'; readonly after: number })
  /** The hub is through with a conversation it held, until it sends to it again: the host may put it away from its person's list, as it does any other that rests. It need not be open. Only to a host that named `hold`. */
  | (Named & { readonly do: 'settle' })
  /** The conversation is called `name` now, led by `mark`. It need not be open. Only to a host that named `names`. */
  | (Named & { readonly do: 'rename'; readonly name: string; readonly mark: string })
  /** Ends the session's process. What the host keeps of it stays, for a resume. */
  | (Named & { readonly do: 'stop' });

export type Verb = Command['do'];

/**
 * A file on the wire: never its bytes, which would hold back every
 * conversation the line carries, but a path at the hub, which the other
 * side fetches, or stores to, under its own token.
 */
export interface HostFile {
  /** The file's name, as its person or its tool named it. */
  readonly name: string;
  readonly type: string;
  readonly size: number;
  /** Its path at the hub, from the hub's own address. */
  readonly path: string;
}

/** What one turn may take: model spend in US dollars, and steps. A step is one answer of the model, with the tools it calls. A turn past either ends, and its end says which. */
export interface TurnBudget {
  readonly usd: number;
  readonly steps: number;
}

/** What a send lets its turn take. `more`, to a host that named `grow`, is the bigger budget the turn moves to once, by itself, when it nears a limit and still gets somewhere: its host says so (`turn.grew`), and the turn goes on. */
export interface TurnLimits extends TurnBudget {
  readonly more?: TurnBudget;
}

/** All of what a turn runs on, as the hub decided it, so a field left out is a word too. */
export interface TurnRuns {
  /** A model as a start names it; empty is the host's own. */
  readonly model: string;
  /** How hard it thinks; none is the model's own level. */
  readonly effort?: string;
}

/** Where a resume goes on from: a point of the session, the newest entry a turn wrote (`point` on its end), and for a side conversation the conversation whose session it goes on from, in a session of its own. */
export interface ResumeFrom {
  /** The entry to go on after; none goes on in a new session that knows nothing said. */
  readonly at: string | null;
  /** The conversation whose session this one goes on from. */
  readonly fork?: string;
}

/** Each field of a command that only a host that named an ability is sent, by verb. */
const NEEDS: Readonly<Partial<Record<Verb, Readonly<Record<string, Ability>>>>> = { start: { mark: 'names', repository: 'worktree', model: 'model', effort: 'effort', stack: 'stack' }, send: { files: 'files', limits: 'limits', runs: 'switch', hold: 'hold' }, resume: { mark: 'names', from: 'rewind', repository: 'worktree', model: 'model', effort: 'effort', stack: 'stack' } };

/** A command as a host that names `can` takes it: each field it did not name an ability for is left out. */
export function fitTo<C extends { readonly do: Verb }>(command: C, can: readonly Ability[]): C {
  const needs = NEEDS[command.do];
  if (!needs) return command;
  const fits: Record<string, unknown> = Object.fromEntries(Object.entries(command).filter(([k]) => !(k in needs) || can.includes(needs[k]!)));
  const limits = fits['limits'] as TurnLimits | undefined;
  if (limits?.more && !can.includes('grow')) fits['limits'] = { usd: limits.usd, steps: limits.steps } satisfies TurnLimits;
  return fits as unknown as C;
}

/** How a turn id the host made begins: a turn the agent began itself. */
export const OWN_TURN = 'own_';

export const VERBS: readonly Verb[] = ['start', 'send', 'steer', 'answer', 'interrupt', 'stream', 'resume', 'settle', 'rename', 'stop'];

/** A host's answer to one command. */
export type Reply =
  | {
      readonly re: string;
      readonly ok: true;
      /** The session a start or a resume opened: what a later resume names. */
      readonly session?: string;
      /** The number of the conversation's newest event when the host answered: 0 before any. On a start, a resume, and a stream. */
      readonly at?: number;
      /** A stream could not send every event asked for: the oldest were let go. */
      readonly gap?: true;
    }
  | { readonly re: string; readonly ok: false; readonly why: Refusal; readonly says: string };

export interface Tokens {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

export interface Todo {
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
  readonly activeForm: string;
}

export interface HostQuestion {
  readonly question: string;
  readonly header: string;
  readonly options: readonly { readonly label: string; readonly description: string }[];
  readonly multiSelect: boolean;
}

/**
 * What the agent waits on its person for: answers to its questions, a yes to
 * the plan it proposed, or, from a host that named `secrets`, a secret its
 * person types into a private card, which the hub stores under `name` where
 * the agent never reads it.
 */
export type HostAsk =
  | { readonly kind: 'question'; readonly questions: readonly HostQuestion[] }
  | { readonly kind: 'plan'; readonly plan: string }
  | { readonly kind: 'secret'; readonly name: string; readonly label: string; readonly reason: string };

/** The person's answer: each question's text to its answer, a yes or no to a plan, or whether a secret was stored, never its value; `note` is their own words beside it. */
export interface HostAnswer {
  readonly answers?: Readonly<Record<string, string>>;
  readonly allow?: boolean;
  readonly saved?: boolean;
  readonly note?: string;
}

/** How a turn ended: by itself, stopped by an interrupt, or failed. */
export type Outcome = 'done' | 'stopped' | 'failed';

/** One thing a conversation did, as the hub keeps it. */
export type HostEvent =
  /**
   * A turn began. One the hub sent names the hub's turn and its message. One the agent began itself (a background
   * task woke it) has a turn id the host made, which starts `own_`, and an empty message. `model` is the one that
   * answers, or empty before the host knows.
   */
  | { readonly kind: 'turn.started'; readonly turn: string; readonly message: string; readonly model: string }
  /** More of the answer's text, or of its thinking: `block` counts the answer's parts from 0. */
  | { readonly kind: 'text'; readonly turn: string; readonly block: number; readonly delta: string }
  | { readonly kind: 'thinking'; readonly turn: string; readonly block: number; readonly delta: string }
  /** A tool call; `parent` is the call of the subagent it runs under. */
  | { readonly kind: 'tool.started'; readonly turn: string; readonly call: string; readonly name: string; readonly input: unknown; readonly parent?: string }
  /** `input` is the call's whole input, where its start was told before all of it was there. `pictures` are those the tool handed the agent, each by its path at the hub, which the host stored it to. */
  | { readonly kind: 'tool.ended'; readonly call: string; readonly input?: unknown; readonly output: string; readonly error: boolean; readonly pictures?: readonly HostFile[] }
  | { readonly kind: 'todos'; readonly turn: string; readonly todos: readonly Todo[] }
  /** The agent waits on its person, in the tool call `call`, until an `answer` names it or the turn ends. */
  | { readonly kind: 'asked'; readonly turn: string; readonly call: string; readonly ask: HostAsk }
  /** The turn neared the limit `why` and goes on, on the bigger budget its send named. `costUsd` is what it had spent by then, where the host knows. */
  | { readonly kind: 'turn.grew'; readonly turn: string; readonly why: LimitHit; readonly usd: number; readonly steps: number; readonly costUsd?: number }
  /** `point` is the newest entry of the session the turn wrote, where a resume may go on from; `limit` the limit that ended it; `resumable` a turn the host cut short, which its person may go on with; `running`, from a host that named `hold`, that a command or a subagent the agent left going still runs, so its work is not over; `context` what the session holds now, in tokens, and how long the model keeps it cached, where the agent said. */
  | { readonly kind: 'turn.ended'; readonly turn: string; readonly outcome: Outcome; readonly model: string; readonly tokens: Tokens; readonly costUsd: number; readonly ms: number; readonly error?: string; readonly point?: string; readonly limit?: LimitHit; readonly resumable?: true; readonly running?: true; readonly context?: { readonly tokens: number; readonly cacheMs: number } }
  /** The agent's guess at its person's next message. */
  | { readonly kind: 'suggestion'; readonly turn: string; readonly text: string }
  /** Work the agent handed a subagent or a command in the background, and its end. `link` opens the subagent's own conversation, where the host keeps it one. */
  | { readonly kind: 'task.started'; readonly task: string; readonly description: string; readonly call?: string; readonly background: boolean; readonly link?: string }
  | { readonly kind: 'task.ended'; readonly task: string; readonly status: 'completed' | 'failed' | 'stopped'; readonly summary: string }
  /** The session's context was compacted: by the agent at its ceiling, or by a command. */
  | { readonly kind: 'compacted'; readonly trigger: 'manual' | 'auto'; readonly before: number; readonly after?: number }
  /** The model's usage limits for the credential the host spends, when they change. */
  | { readonly kind: 'limits'; readonly status: 'allowed' | 'allowed_warning' | 'rejected'; readonly window?: string; readonly used?: number; readonly resetsAt?: string }
  /**
   * A push the agent's shell made: the repository as `host/owner/name`, the branch it went to, and the commits
   * the push published there first, oldest first and at most `PUSH_COMMITS` of them, the newest. Each is told
   * whole, so the hub knows whose work it is before any forge says so.
   */
  | { readonly kind: 'pushed'; readonly repository: string; readonly branch: string; readonly commits: readonly PushedCommit[] }
  /** A steer's message: the agent read it in the turn (`taken`), or let it go unread, and the hub sends it as the next turn. */
  | { readonly kind: 'steered'; readonly message: string; readonly taken: boolean }
  /** The session's process is gone: a stop ended it, it rested too long, or it fell over. The next message needs a resume. */
  | { readonly kind: 'session.ended'; readonly why: 'stopped' | 'idle' | 'exited'; readonly error?: string };

export type HostEventKind = HostEvent['kind'];

/** One commit of a push: its whole hash, its message, and the files it changed. */
export interface PushedCommit {
  readonly sha: string;
  readonly message: string;
  readonly files: readonly string[];
}

/** The most commits one `pushed` names. */
export const PUSH_COMMITS = 20;

/** The limit that ended a turn. */
export type LimitHit = 'cost' | 'steps';

/** An event of a kind this side does not know, from a host of a newer release: the hub passes over it and keeps its place. */
export interface PassedEvent {
  readonly kind: 'passed';
  /** The kind it said it was. */
  readonly was: string;
}

/** An event on the wire: its conversation, and its place, which counts from 1 each time the conversation is opened. */
export interface EventFrame {
  readonly conversation: string;
  readonly n: number;
  /** Where the frame carries several pieces of one answer's text merged, to a hub that takes `merged`: the place of the first, `n` the last's. */
  readonly from?: number;
  readonly event: HostEvent | PassedEvent;
}

/**
 * What a hub takes beyond the contract's own frames, as it answers each
 * batch a host sends (ORC-0077, "How the contract grows"). `merged`: one
 * frame may carry the pieces of one answer's text that follow each other,
 * numbered from `from` to `n`. A host merges nothing for a hub that does
 * not name it. `room`: the shared host may tell what it runs and where
 * (room.ts).
 */
export const HUB_TAKES: readonly string[] = ['merged', 'room'];

/** A verb a host may lack: its agent app gives no way to stop a turn part way, to hand it words mid-turn, to put a question to its person, or to send events again. Every host does the other four. A host that cannot answer never asks. */
export type Optional = 'interrupt' | 'steer' | 'answer' | 'stream';

/**
 * A host's first frame: the contract it speaks, the agent it runs, the
 * person it runs for, what it can do beyond every host's verbs, the verbs it
 * cannot do, which it refuses as `cannot`, and the conversations it still
 * holds open. A name this side does not know, in `can` or `cannot`, is a
 * newer host's, and is passed over.
 */
export interface Hello {
  readonly hello: number;
  readonly agent: string;
  /** The person it runs for; empty for a shared host, which runs each conversation for the person its start names. */
  readonly person: string;
  /** What it can do, each name as the host said it, one this side does not know yet included; none is a host that does the contract's verbs alone, and still runs a conversation. */
  readonly can?: readonly string[];
  readonly cannot?: readonly string[];
  /** The conversations a host that started again still holds open, their turns, the work left running in them, and their commands with them: Graft picks up those its last copy left going (GRF-1005). Every other one is closed. */
  readonly holds?: readonly string[];
}

/**
 * Its person named a conversation themself, where they see it on the host.
 * `name` carries no mark. It is no event, since the conversation need not
 * be open. A host tells it only of a conversation the hub gave a mark.
 */
export interface NamedFrame {
  readonly named: { readonly conversation: string; readonly name: string };
}

export type FromHost = Hello | Reply | EventFrame | RoomFrame | NamedFrame;

type Fields = Readonly<Record<string, unknown>>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Fields, k: string): boolean => typeof o[k] === 'string';
const filled = (o: Fields, k: string): boolean => typeof o[k] === 'string' && o[k] !== '';
const num = (o: Fields, k: string): boolean => typeof o[k] === 'number' && Number.isFinite(o[k]);
const count = (o: Fields, k: string): boolean => Number.isInteger(o[k]) && (o[k] as number) >= 0;
const optStr = (o: Fields, k: string): boolean => o[k] === undefined || str(o, k);

function json(line: string): Fields | undefined {
  try {
    const v: unknown = JSON.parse(line);
    return isObject(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

function commandFits(o: Fields): boolean {
  if (!filled(o, 'id') || !filled(o, 'conversation')) return false;
  switch (o['do']) {
    case 'start':
      return filled(o, 'person') && str(o, 'name') && (o['mark'] === undefined || filled(o, 'mark'));
    case 'resume':
      return filled(o, 'person') && str(o, 'name') && filled(o, 'session') && (o['mark'] === undefined || filled(o, 'mark')) && (o['from'] === undefined || isFrom(o['from']));
    case 'send':
      return filled(o, 'turn') && filled(o, 'message') && str(o, 'words') && (o['files'] === undefined || (Array.isArray(o['files']) && o['files'].every(isFile))) && (o['limits'] === undefined || isLimits(o['limits'])) && (o['runs'] === undefined || isRuns(o['runs'])) && (o['hold'] === undefined || o['hold'] === true);
    case 'steer':
      return filled(o, 'turn') && filled(o, 'message') && str(o, 'words');
    case 'answer':
      return filled(o, 'call') && isAnswer(o['answer']);
    case 'stream':
      return count(o, 'after');
    case 'rename':
      return filled(o, 'name') && filled(o, 'mark');
    case 'interrupt':
    case 'settle':
    case 'stop':
      return true;
    default:
      return false;
  }
}

/** A file by its path at the hub; one that carries its bytes is no file of this contract. */
const isFile = (v: unknown): boolean => isObject(v) && filled(v, 'name') && str(v, 'type') && count(v, 'size') && filled(v, 'path') && String(v['path']).startsWith('/') && !('data' in v);

const isFrom = (v: unknown): boolean => isObject(v) && (v['at'] === null || filled(v, 'at')) && (v['fork'] === undefined || filled(v, 'fork'));
const isRuns = (v: unknown): boolean => isObject(v) && str(v, 'model') && optStr(v, 'effort');
const isBudget = (v: unknown): v is Fields => isObject(v) && num(v, 'usd') && (v['usd'] as number) >= 0 && count(v, 'steps');
const isLimits = (v: unknown): boolean => isBudget(v) && (v['more'] === undefined || isBudget(v['more']));

/** Reads one command off the wire; anything that is not one, whole, answers undefined. */
export function parseCommand(line: string): Command | undefined {
  const o = json(line);
  return o && commandFits(o) ? (o as unknown as Command) : undefined;
}

/** The id of a frame that is not a command, when it names one: the refusal answers it. */
export function frameId(line: string): string {
  const o = json(line);
  return o && typeof o['id'] === 'string' ? o['id'] : '';
}

const isQuestion = (v: unknown): boolean =>
  isObject(v) && filled(v, 'question') && str(v, 'header') && typeof v['multiSelect'] === 'boolean' && Array.isArray(v['options']) && v['options'].every((x) => isObject(x) && str(x, 'label') && str(x, 'description'));
/** A question, a plan, or a secret an agent waits on its person for, as `asked` carries it. */
export const isAsk = (v: unknown): boolean =>
  isObject(v) &&
  ((v['kind'] === 'question' && Array.isArray(v['questions']) && v['questions'].length > 0 && v['questions'].every(isQuestion)) || (v['kind'] === 'plan' && str(v, 'plan')) || (v['kind'] === 'secret' && filled(v, 'name') && filled(v, 'label') && str(v, 'reason')));
const isAnswer = (v: unknown): boolean =>
  isObject(v) &&
  (v['answers'] === undefined || (isObject(v['answers']) && Object.values(v['answers']).every((x) => typeof x === 'string'))) &&
  (v['allow'] === undefined || typeof v['allow'] === 'boolean') &&
  (v['saved'] === undefined || typeof v['saved'] === 'boolean') &&
  optStr(v, 'note');
const isTokens = (v: unknown): boolean => isObject(v) && num(v, 'input') && num(v, 'output') && num(v, 'cacheRead') && num(v, 'cacheWrite');
const isTodo = (v: unknown): boolean => isObject(v) && str(v, 'content') && str(v, 'activeForm') && ['pending', 'in_progress', 'completed'].includes(String(v['status']));

const isCommit = (v: unknown): boolean => isObject(v) && typeof v['sha'] === 'string' && /^[0-9a-f]{40,64}$/.test(v['sha']) && str(v, 'message') && Array.isArray(v['files']) && v['files'].every((x) => typeof x === 'string');

function eventFits(o: Fields): boolean {
  switch (o['kind']) {
    case 'turn.started':
      return filled(o, 'turn') && str(o, 'message') && str(o, 'model');
    case 'text':
    case 'thinking':
      return filled(o, 'turn') && count(o, 'block') && str(o, 'delta');
    case 'tool.started':
      return filled(o, 'turn') && filled(o, 'call') && str(o, 'name') && 'input' in o && optStr(o, 'parent');
    case 'tool.ended':
      return filled(o, 'call') && str(o, 'output') && typeof o['error'] === 'boolean' && (o['pictures'] === undefined || (Array.isArray(o['pictures']) && o['pictures'].every(isFile)));
    case 'todos':
      return filled(o, 'turn') && Array.isArray(o['todos']) && o['todos'].every(isTodo);
    case 'asked':
      return filled(o, 'turn') && filled(o, 'call') && isAsk(o['ask']);
    case 'turn.grew':
      return filled(o, 'turn') && (o['why'] === 'cost' || o['why'] === 'steps') && isBudget(o) && (o['costUsd'] === undefined || num(o, 'costUsd'));
    case 'turn.ended':
      return filled(o, 'turn') && ['done', 'stopped', 'failed'].includes(String(o['outcome'])) && str(o, 'model') && isTokens(o['tokens']) && num(o, 'costUsd') && num(o, 'ms') && optStr(o, 'error') && optStr(o, 'point') && (o['limit'] === undefined || o['limit'] === 'cost' || o['limit'] === 'steps') && (o['resumable'] === undefined || o['resumable'] === true) && (o['running'] === undefined || o['running'] === true) && (o['context'] === undefined || (isObject(o['context']) && count(o['context'], 'tokens') && count(o['context'], 'cacheMs')));
    case 'suggestion':
      return filled(o, 'turn') && filled(o, 'text');
    case 'task.started':
      return filled(o, 'task') && str(o, 'description') && optStr(o, 'call') && typeof o['background'] === 'boolean' && optStr(o, 'link');
    case 'task.ended':
      return filled(o, 'task') && ['completed', 'failed', 'stopped'].includes(String(o['status'])) && str(o, 'summary');
    case 'compacted':
      return (o['trigger'] === 'manual' || o['trigger'] === 'auto') && count(o, 'before') && (o['after'] === undefined || count(o, 'after'));
    case 'limits':
      return ['allowed', 'allowed_warning', 'rejected'].includes(String(o['status'])) && optStr(o, 'window') && (o['used'] === undefined || num(o, 'used')) && optStr(o, 'resetsAt');
    case 'pushed':
      return filled(o, 'repository') && filled(o, 'branch') && Array.isArray(o['commits']) && o['commits'].length > 0 && o['commits'].length <= PUSH_COMMITS && o['commits'].every(isCommit);
    case 'steered':
      return filled(o, 'message') && typeof o['taken'] === 'boolean';
    case 'session.ended':
      return ['stopped', 'idle', 'exited'].includes(String(o['why'])) && optStr(o, 'error');
    default:
      return false;
  }
}

/** Every kind this hub knows, each once: the type refuses one left out. */
const KNOWN: Readonly<Record<HostEventKind, true>> = { 'turn.started': true, text: true, thinking: true, 'tool.started': true, 'tool.ended': true, todos: true, asked: true, 'turn.grew': true, 'turn.ended': true, steered: true, 'session.ended': true, suggestion: true, 'task.started': true, 'task.ended': true, compacted: true, limits: true, pushed: true };

function replyFits(o: Fields): boolean {
  if (!str(o, 're')) return false;
  if (o['ok'] === true) return optStr(o, 'session') && (o['at'] === undefined || count(o, 'at')) && (o['gap'] === undefined || o['gap'] === true);
  return o['ok'] === false && (REFUSALS as readonly unknown[]).includes(o['why']) && str(o, 'says');
}

const names = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== ''));


/** The names of a list, each once. One shaped like no name is left out, for the hub keeps the rest in its database. */
const named = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[a-z][a-z-]{0,39}$/.test(x)))] : []);

function helloOf(o: Fields): Hello | undefined {
  if (!count(o, 'hello') || !filled(o, 'agent') || !str(o, 'person') || !names(o['can']) || !names(o['cannot']) || !names(o['holds'])) return undefined;
  const { can: _can, cannot: _cannot, ...rest } = o;
  const [can, cannot] = [named(o['can']), named(o['cannot'])];
  return { ...(rest as unknown as Hello), ...(can.length ? { can } : {}), ...(cannot.length ? { cannot } : {}) };
}

/** Reads one frame a host sent; anything that is not one, whole, answers undefined. */
export function parseFromHost(line: string): FromHost | undefined {
  const o = json(line);
  if (!o) return undefined;
  if ('hello' in o) return helloOf(o);
  if ('re' in o) return replyFits(o) ? (o as unknown as Reply) : undefined;
  if ('room' in o) {
    const room = roomOf(o['room']);
    return room && { room };
  }
  if ('named' in o) return isObject(o['named']) && filled(o['named'], 'conversation') && filled(o['named'], 'name') ? (o as unknown as NamedFrame) : undefined;
  if (!filled(o, 'conversation') || !count(o, 'n') || o['n'] === 0 || !isObject(o['event'])) return undefined;
  if (o['from'] !== undefined && !(count(o, 'from') && (o['from'] as number) >= 1 && (o['from'] as number) <= (o['n'] as number))) return undefined;
  const e = o['event'];
  if (eventFits(e)) return o as unknown as EventFrame;
  // A kind this side does not know is a newer host's: its place is kept, and nothing else. A known kind that does not fit is no frame.
  if (filled(e, 'kind') && !Object.hasOwn(KNOWN, String(e['kind']))) return { conversation: String(o['conversation']), n: o['n'] as number, event: { kind: 'passed', was: String(e['kind']) } };
  return undefined;
}

/**
 * Reads one frame a host sent, as the hub does: an event of a known kind
 * that does not fit keeps its place and nothing else, as one of a kind this
 * side does not know. A place left out reads as a gap the host can never
 * fill, and nothing behind it is heard. A session that ended has ended
 * whatever else its frame says. The bench holds a host to `parseFromHost`.
 */
export function frameFromHost(line: string): FromHost | undefined {
  const fits = parseFromHost(line);
  if (fits) return fits;
  const o = json(line);
  if (!o || !filled(o, 'conversation') || !count(o, 'n') || o['n'] === 0 || !isObject(o['event']) || !filled(o['event'], 'kind')) return undefined;
  const [n, from, kind] = [o['n'] as number, o['from'], String(o['event']['kind'])];
  return { conversation: String(o['conversation']), n, ...(typeof from === 'number' && from >= 1 && from <= n ? { from } : {}), event: kind === 'session.ended' ? { kind, why: 'exited' } : { kind: 'passed', was: kind } };
}

export const isHello = (f: FromHost): f is Hello => 'hello' in f;
export const isReply = (f: FromHost): f is Reply => 're' in f;
export const isEvent = (f: FromHost): f is EventFrame => 'n' in f;
export const isRoom = (f: FromHost): f is RoomFrame => 'room' in f;
export const isNamed = (f: FromHost): f is NamedFrame => 'named' in f;

/** A frame as its line on the wire. */
export const encode = (f: Command | FromHost): string => JSON.stringify(f);
