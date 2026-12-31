/**
 * The reference host: the contract in the fewest lines, in one process,
 * with the scripted agent. The hub's own tests talk to it in place of a
 * machine, and the suite's tests use it to show the suite passes a host
 * that keeps the contract and fails one that breaks it (`flaw`).
 */
import { HOST_CONTRACT, OWN_TURN, encode, type Ability, frameId, parseCommand, type Command, type EventFrame, type FromHost, type HostAnswer, type HostEvent, type Optional, type Refusal } from './contract.ts';
import { LATER_SECONDS, QUESTION_ASKED, scripted } from './test-agent.ts';
import { Lines, type Wire } from './wire.ts';

/** A way a host breaks the contract, for the suite's own tests. */
export type Flaw = 'runs-anyone' | 'skips-a-number' | 'forgets-what-was-said' | 'never-busy' | 'runs-a-turn-twice';

export interface ReferenceOptions {
  /** The person the host runs for; empty for a shared host, which runs every person's. */
  readonly person: string;
  readonly flaw?: Flaw;
  /** What each turn a message began says it cost, in US dollars; nothing unless named. */
  readonly costUsd?: number;
  /** Verbs this host says it cannot do, as an agent app with no way to do them would. */
  readonly cannot?: readonly Optional[];
  /** What this host names that it can do; the scripted agent takes what each asks for and goes on. */
  readonly can?: readonly Ability[];
  /** How long the `later` ask's command really runs, in milliseconds; a test makes it short. */
  readonly laterMs?: number;
  /** The scripted agent's pause between two pieces of a long answer, in milliseconds: a bench sets a model's pace. */
  readonly pieceMs?: number;
  /** How long a conversation rests after a turn until the host lets it go as idle, in milliseconds; it holds every one until it is stopped when absent. */
  readonly idleMs?: number;
  /** A long answer goes on until it is steered or stopped, for a test of either: however slow the machine, the turn is still under way when the steer or the stop comes. */
  readonly endless?: boolean;
  /** What the agent does with each message in place of the scripted asks, one act at a time: a preview or a film plays its part with it. */
  readonly play?: (words: string, conversation: string) => AsyncIterable<Act>;
}

/** What a conversation says when its scripted part threw, with why after it. */
export const PART_STOPPED = "This agent's part stopped";
/** One thing a playing agent does: says words, calls a tool, which ended when the act is given, or stops a while, as a model that thinks does. */
export type Act = { readonly say: string } | { readonly tool: string; readonly input: unknown; readonly output: string } | { readonly wait: number };

/** A session the host keeps past its process: its id, and what its person said in it. */
interface Kept {
  readonly session: string;
  readonly said: string[];
}

/** A conversation open in one process of the host. */
interface Open {
  readonly kept: Kept;
  n: number;
  readonly log: EventFrame[];
  /** Ends the turn under way as stopped; none while no turn runs. */
  halt?: (() => void) | undefined;
  /** The turn under way, and how a steer reaches it; none while no turn runs. */
  turn?: string | undefined;
  steer?: ((message: string, words: string) => void) | undefined;
  /** The call a question of the turn waits in, and how its answer reaches it; none while nothing waits. */
  asking?: { readonly call: string; readonly answer: (a: HostAnswer) => void } | undefined;
  /** Whether the conversation is open still: work left running wakes no agent once it is not. */
  live: boolean;
  /** The turns it took: one sent again begins nothing. */
  readonly took: Set<string>;
}

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
/** The scripted agent's pause between two pieces of a long answer. */
const TICK_MS = 2;
/** Lines of a long answer in one piece: it runs long enough to be stopped part way, and a host that cannot stop it ends well inside a case's wait. */
const LINES_PER_PIECE = 10;
/** A playing agent's pace: a few words at a time, as a model's words come, and as long in each tool as a short call takes. */
const PLAY = { words: /(?:\S+\s*){1,3}/g, sayMs: 45, toolMs: 700 } as const;
const rest = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export class ReferenceHost {
  /** What the host keeps on its disk: a conversation's session outlives the process that ran it. */
  private readonly disk = new Map<string, Kept>();
  private sessions = 0;

  constructor(private readonly o: ReferenceOptions) {}

  /** Starts one process of the host and answers the wire to it. */
  open(): Wire {
    const lines = new Lines();
    const open = new Map<string, Open>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let owned = 0;
    const out = (f: FromHost): void => lines.push(encode(f));
    const later = (ms: number, run: () => void): ReturnType<typeof setTimeout> => {
      const t = setTimeout(() => {
        timers.delete(t);
        run();
      }, ms);
      timers.add(t);
      return t;
    };
    const emit = (conversation: string, c: Open, event: HostEvent): void => {
      c.n += this.o.flaw === 'skips-a-number' && c.n === 1 ? 2 : 1;
      const frame = { conversation, n: c.n, event };
      c.log.push(frame);
      out(frame);
    };
    const refuse = (re: string, why: Refusal, says: string): void => out({ re, ok: false, why, says });
    const mine = (c: Extract<Command, { person: string }>): boolean => this.o.flaw === 'runs-anyone' || this.o.person === '' || c.person === this.o.person;

    const cannot = (verb: Optional): boolean => this.o.cannot?.includes(verb) ?? false;
    const no = (re: string, verb: Optional): void => refuse(re, 'cannot', `This host has no way to ${verb}.`);

    /** The agent begins a turn of its own once no turn runs: the work it left running ended. */
    const wake = (conversation: string, at: Open, word: string): void => {
      if (!at.live) return;
      if (at.halt) return void later(TICK_MS, () => wake(conversation, at, word));
      const turn = `${OWN_TURN}${++owned}`;
      emit(conversation, at, { kind: 'turn.started', turn, message: '', model: 'scripted' });
      emit(conversation, at, { kind: 'text', turn, block: 0, delta: word });
      emit(conversation, at, { kind: 'turn.ended', turn, outcome: 'done', model: 'scripted', tokens: NO_TOKENS, costUsd: 0, ms: 0 });
    };

    /** Lets a conversation go once no turn has run in it since this one ended; its session stays, for the next resume. */
    const letGo = (conversation: string, at: Open): void => {
      const turns = at.took.size;
      if (this.o.idleMs === undefined) return;
      later(this.o.idleMs, () => {
        if (!at.live || at.halt || at.took.size !== turns) return;
        at.live = false;
        emit(conversation, at, { kind: 'session.ended', why: 'idle' });
        open.delete(conversation);
      });
    };

    const run = (c: Extract<Command, { do: 'send' }>, at: Open): void => {
      const started = Date.now();
      // The turn's own flag: a step that wakes after its turn ended does nothing, whatever turn runs by then.
      let live = true;
      // A steer waits for the agent's next step, as a real agent reads one between its steps.
      let steered: { readonly message: string; readonly words: string } | undefined;
      const end = (outcome: 'done' | 'stopped', running = false): void => {
        live = false;
        at.halt = at.turn = at.steer = at.asking = undefined;
        if (steered) emit(c.conversation, at, { kind: 'steered', message: steered.message, taken: false });
        emit(c.conversation, at, { kind: 'turn.ended', turn: c.turn, outcome, model: 'scripted', tokens: NO_TOKENS, costUsd: this.o.costUsd ?? 0, ms: Date.now() - started, ...(running && this.o.can?.includes('hold') ? { running: true as const } : {}) });
        if (!running) letGo(c.conversation, at);
      };
      const say = (words: string): void => {
        const half = Math.ceil(words.length / 2);
        emit(c.conversation, at, { kind: 'text', turn: c.turn, block: 0, delta: words.slice(0, half) });
        if (words.length > half) emit(c.conversation, at, { kind: 'text', turn: c.turn, block: 0, delta: words.slice(half) });
      };
      let script = scripted(c.words, this.o.flaw === 'forgets-what-was-said' ? [] : at.kept.said);
      at.kept.said.push(c.words);
      at.halt = () => end('stopped');
      at.turn = c.turn;
      at.steer = (message, words) => (steered = { message, words });
      emit(c.conversation, at, { kind: 'turn.started', turn: c.turn, message: c.message, model: 'scripted' });
      const step = (next: number): void => {
        if (!live) return;
        if (steered) {
          // The agent reads the steer as its instruction now, and the turn goes on with it.
          emit(c.conversation, at, { kind: 'steered', message: steered.message, taken: true });
          script = scripted(steered.words, at.kept.said);
          at.kept.said.push(steered.words);
          steered = undefined;
        }
        if ('say' in script) {
          say(script.say);
          return end('done');
        }
        if ('echo' in script) {
          const call = `call_${c.turn}`;
          emit(c.conversation, at, { kind: 'tool.started', turn: c.turn, call, name: 'Bash', input: { command: `echo ${script.echo}` } });
          emit(c.conversation, at, { kind: 'tool.ended', call, output: `${script.echo}\n`, error: false });
          say(script.echo);
          return end('done');
        }
        if ('ask' in script) {
          const call = `ask_${c.turn}`;
          const options = script.ask.map((label) => ({ label, description: '' }));
          at.asking = {
            call,
            answer: (a) => {
              at.asking = undefined;
              script = { say: a.answers?.[QUESTION_ASKED] ?? 'NONE' };
              later(TICK_MS, () => step(next));
            },
          };
          emit(c.conversation, at, { kind: 'asked', turn: c.turn, call, ask: { kind: 'question', questions: [{ question: QUESTION_ASKED, header: 'Pick', options, multiSelect: false }] } });
          return;
        }
        if ('later' in script) {
          const call = `call_${c.turn}`;
          emit(c.conversation, at, { kind: 'tool.started', turn: c.turn, call, name: 'Bash', input: { command: `sleep ${LATER_SECONDS} && echo ${script.later}`, run_in_background: true } });
          emit(c.conversation, at, { kind: 'tool.ended', call, output: 'Command running in background.', error: false });
          say('STARTED');
          const word = script.later;
          later(this.o.laterMs ?? LATER_SECONDS * 1000, () => wake(c.conversation, at, word));
          return end('done', true);
        }
        const count = this.o.endless ? Infinity : script.count;
        if (next > count) return end('done');
        const last = Math.min(count, next + LINES_PER_PIECE - 1);
        emit(c.conversation, at, { kind: 'text', turn: c.turn, block: 0, delta: Array.from({ length: last - next + 1 }, (_, i) => `${next + i}\n`).join('') });
        later(this.o.pieceMs ?? TICK_MS, () => step(last + 1));
      };
      /** Plays the turn: every act in its order, until the turn is stopped. */
      const play = async (acts: AsyncIterable<Act>): Promise<void> => {
        let block = 0;
        let calls = 0;
        for await (const act of acts) {
          if (!live) return;
          if ('wait' in act) await rest(act.wait);
          else if ('tool' in act) {
            const call = `call_${c.turn}_${++calls}`;
            emit(c.conversation, at, { kind: 'tool.started', turn: c.turn, call, name: act.tool, input: act.input });
            await rest(PLAY.toolMs);
            if (!live) return;
            emit(c.conversation, at, { kind: 'tool.ended', call, output: act.output, error: false });
            block++;
          } else
            for (const piece of act.say.match(PLAY.words) ?? []) {
              if (!live) return;
              emit(c.conversation, at, { kind: 'text', turn: c.turn, block, delta: piece });
              await rest(PLAY.sayMs);
            }
        }
        if (live) end('done');
      };
      if (this.o.play) return void play(this.o.play(c.words, c.conversation)).catch((err: unknown) => live && (say(`${PART_STOPPED}: ${err instanceof Error ? err.message : String(err)}`), end('done')));
      later(TICK_MS, () => step(1));
    };

    const handle = (line: string): void => {
      const c = parseCommand(line);
      if (!c) return refuse(frameId(line), 'bad-frame', 'That frame is not a command of this contract.');
      const at = open.get(c.conversation);
      if (c.do === 'start' || c.do === 'resume') {
        if (!mine(c)) return refuse(c.id, 'not-yours', `This host runs only for ${this.o.person}.`);
        if (at && (c.do === 'start' || at.kept.session === c.session)) return out({ re: c.id, ok: true, session: at.kept.session, at: at.n });
        const kept = c.do === 'resume' ? this.disk.get(c.conversation) : { session: `ses_${++this.sessions}`, said: [] };
        if (!kept || (c.do === 'resume' && kept.session !== c.session)) return refuse(c.id, 'no-session', 'This host does not hold that session.');
        this.disk.set(c.conversation, kept);
        open.set(c.conversation, { kept, n: 0, log: [], live: true, took: new Set() });
        return out({ re: c.id, ok: true, session: kept.session, at: 0 });
      }
      if (c.do === 'settle') return this.o.can?.includes('hold') ? out({ re: c.id, ok: true }) : refuse(c.id, 'bad-frame', 'This host keeps no conversation in view for the hub.');
      if (c.do === 'rename') return this.o.can?.includes('names') ? out({ re: c.id, ok: true }) : refuse(c.id, 'bad-frame', 'This host shows no names.');
      if (!at) return refuse(c.id, 'no-conversation', 'That conversation is not open on this host.');
      if (c.do === 'send') {
        if (at.took.has(c.turn) && this.o.flaw !== 'runs-a-turn-twice') return out({ re: c.id, ok: true });
        if (at.halt && this.o.flaw !== 'never-busy') return refuse(c.id, 'busy', 'A turn of this conversation runs already.');
        at.took.add(c.turn);
        out({ re: c.id, ok: true });
        return run(c, at);
      }
      if (c.do === 'steer') {
        if (cannot('steer')) return no(c.id, 'steer');
        if (at.took.has(c.message)) return out({ re: c.id, ok: true });
        if (!at.steer || at.turn !== c.turn) return refuse(c.id, 'no-turn', 'That turn is not running.');
        at.took.add(c.message);
        at.steer(c.message, c.words);
        return out({ re: c.id, ok: true });
      }
      if (c.do === 'answer') {
        if (cannot('answer')) return no(c.id, 'answer');
        if (at.asking?.call !== c.call) return refuse(c.id, 'no-turn', 'No question waits on that call.');
        out({ re: c.id, ok: true });
        return at.asking.answer(c.answer);
      }
      if (c.do === 'interrupt') {
        if (cannot('interrupt')) return no(c.id, 'interrupt');
        out({ re: c.id, ok: true });
        return at.halt?.();
      }
      if (c.do === 'stream') {
        if (cannot('stream')) return no(c.id, 'stream');
        out({ re: c.id, ok: true, at: at.n });
        for (const frame of at.log) if (frame.n > c.after) out(frame);
        return;
      }
      at.halt?.();
      at.live = false;
      emit(c.conversation, at, { kind: 'session.ended', why: 'stopped' });
      open.delete(c.conversation);
      out({ re: c.id, ok: true });
    };

    out({ hello: HOST_CONTRACT, agent: 'scripted', person: this.o.person, ...(this.o.can?.length ? { can: this.o.can } : {}), ...(this.o.cannot?.length ? { cannot: this.o.cannot } : {}) });
    return {
      send: (line) => handle(line),
      lines,
      close: async () => {
        for (const t of timers) clearTimeout(t);
        timers.clear();
        for (const at of open.values()) at.live = false;
        open.clear();
        lines.end();
      },
    };
  }
}
