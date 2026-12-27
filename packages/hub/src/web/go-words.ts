/** How a go's move reads to a person (VAN-3211), pure so the app and the hub share it. */
import type { GoMove } from '../tracking/go.ts';

/** Whose move, in words a person reads. */
export const MOVE_WORD: Readonly<Record<GoMove, string>> = { run: 'an agent works it', machine: 'waits on your machine', person: 'waits on you', proof: 'waits on proof', held: 'paused by a limit' };

/** Whose move, as the short chip on a row of started work. */
export const MOVE_CHIP: Readonly<Record<GoMove, string>> = { run: 'Building', machine: 'Your machine', person: 'Asks you', proof: 'Built', held: 'Paused' };

/** The tone of a move: an agent working it, or the hub reading its proof, is fine; anything that waits on the person is theirs to look at. */
export const MOVE_TONE: Readonly<Record<GoMove, 'ok' | 'warn'>> = { run: 'ok', machine: 'warn', person: 'warn', proof: 'ok', held: 'warn' };
