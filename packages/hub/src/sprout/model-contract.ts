/** The models a person may pick for a conversation, and whether Claude answered for them. */
import type { Effort } from './contract.ts';

/** A model Sprout may answer with, as Claude Code lists it for the hub's credential. */
export interface SproutModel {
  /** What a conversation sends to pick it. */
  readonly value: string;
  readonly name: string;
  readonly description: string;
  /** The levels it thinks at; empty when it takes none. */
  readonly efforts: readonly Effort[];
}

/** Whether Claude answered the hub's last ask for its models: `error` says why not, in Claude Code's words. */
export interface SproutReach {
  readonly state: 'ready' | 'error';
  readonly message?: string;
  readonly checkedAt: string;
}

/** The models a person may pick, the one a conversation that picked none takes (empty: its template's), whether an admin locked it (ORC-0080 point 6), and whether Claude answered. */
export interface SproutModels {
  readonly models: readonly SproutModel[];
  readonly default: string;
  readonly locked?: true;
  readonly reach: SproutReach;
}
