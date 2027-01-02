/** How a go reads to a person (VAN-3211), pure so the app and the hub share it: who started the work, and whose move it is, as this reader is told of it. */
import type { Go, GoMove } from '../tracking/go.ts';

/** A started piece of work, in the words one reader reads. */
export interface Started {
  /** Who started it: you, or their name. */
  readonly by: string;
  /** Whose move it is: "an agent works it", "waits on you". */
  readonly turn: string;
  /** The same in a word or two, for the chip on a small row. */
  readonly chip: string;
  /** It waits on this reader, or on their machine. */
  readonly yours?: true;
  /** An agent at it, or its proof on the way, is fine; anything that waits is to look at. */
  readonly tone: 'ok' | 'warn';
}

/** It waits on this reader's own hands. */
export const YOUR_TURN = 'waits on you';

/** How many started items wait on a thing, as its row says it. */
export const waitOnIt = (n: number): string => (n === 1 ? '1 waits on it' : `${n} wait on it`);

/** Who started it and whose move it is, by its go; `answer` says whose an open question on it is. */
export function whoseTurn(by: string, go: Pick<Go, 'move' | 'paused' | 'held'>, answer?: 'yours' | 'theirs'): Started {
  const you = by === 'you';
  const mine = you ? { yours: true as const } : {};
  const warn = (turn: string, chip: string, yours: { readonly yours?: true } = {}): Started => ({ by, turn, chip, tone: 'warn', ...yours });
  if (go.paused) return warn('paused', 'Paused');
  if (go.held === 'right' && answer !== 'yours') return warn('waits for a yes to start', 'Waits for a yes');
  if (go.held === 'review' && go.move === 'held') return warn(you ? 'waits on your answer to its check' : 'waits on an answer to its check', you ? 'Asks you' : 'Asks', mine);
  if (answer) return answer === 'yours' ? warn(YOUR_TURN, 'Asks you', { yours: true }) : warn('waits on an answer', 'Asks');
  const waits: Readonly<Record<GoMove, () => Started>> = {
    run: () => ({ by, turn: 'an agent works it', chip: 'Building', tone: 'ok' }),
    machine: () => warn(you ? 'waits on your machine' : `waits on ${by}'s machine`, you ? 'Your machine' : 'Their machine', mine),
    person: () => warn(you ? YOUR_TURN : `waits on ${by}`, you ? 'Asks you' : 'Asks them', mine),
    proof: () => ({ by, turn: 'waits on proof', chip: 'Built', tone: 'ok' }),
    held: () => warn('waits for room under a limit', 'Waits for room'),
  };
  return go.move ? waits[go.move]() : { by, turn: 'about to start', chip: 'Starting', tone: 'ok' };
}

/** The whole line a list says of started work: "Started by you, an agent works it". */
export const startedText = (s: Pick<Started, 'by' | 'turn'>): string => `Started by ${s.by}, ${s.turn}`;
