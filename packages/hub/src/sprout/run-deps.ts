/**
 * What a conversation's run needs from the engine that holds it: the hub,
 * the person's tools and words, the session it starts, and the engine's
 * own say over when a turn may run.
 */
import type { AppContext } from '../context.ts';
import type { Background } from './contract.ts';
import type { From, Person } from './instructions.ts';
import type { TurnBudget } from './meter.ts';
import type { Held, Door, StartSession } from './session.ts';

export interface RunDeps {
  readonly ctx: AppContext;
  /** The person's own tools: the hub's, behind its door, and their outside tools at the runtime's gate. A call they hold for the person's Send is told through `held`. */
  readonly door: (held: Held) => Promise<Door>;
  /** The person as a new session is told of them, with the persona it follows: the one the conversation names, when it names one (VAN-5046 point 7). */
  readonly person: (persona: string | null) => Promise<Person>;
  /** The person's words as Sprout reads them, with where they wrote from before them: the day there, and the page. */
  readonly words: (text: string, from: From) => string;
  readonly start: StartSession;
  /** The engine copy this run is on, as the conversation's lease names it. */
  readonly runner: string;
  /** How long a session's process lives after its turn ends with nothing to do. The model's cache lives on its own clock, so the next message resumes from the database and still reads it (VAN-5042 point 9). */
  readonly idleMs: number;
  /** How long a stopping copy waits for Claude Code to end a turn it hands over; `HAND_MS` when absent. */
  readonly handMs?: number;
  /** Whether the person may run a turn now: why not (their limit, no credential), or what the turn may spend. */
  readonly allow: (card?: Background) => Promise<{ readonly refused: string } | TurnBudget>;
  /** The run let its session go; the engine gives up the lease. */
  readonly closed: (id: string) => void;
  /** A turn ended: the engine lets the next one in, this conversation's or another's. */
  readonly ended: (id: string) => void;
}
