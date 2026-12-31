/**
 * One person's own page of the Control room (VAN-5048): how their agent is
 * set up, what it is signed in to, what acts in their name, and where they
 * can go. The page draws the rest from the pane's own model. What their
 * agent starts with is read apart (`PersonStack`), by the agent and the
 * space asked for, and no word of theirs is in either (VAN-2038). Types
 * alone.
 */
import type { StackLayer } from '../../sprout/stack-text.ts';
import type { Act, Roster } from '../sprout-console/blocks.ts';
import type { SheetAct } from './shape.ts';

/** One fact of the page: its name, what it is now, how it came to be, and what changes it. */
export interface PersonLine {
  readonly k: string;
  readonly v: string;
  readonly sub?: string;
  readonly bad?: true;
  readonly act?: SheetAct;
}

export interface PersonPick {
  readonly value: string;
  readonly label: string;
}

/** What an administrator may do about what is wrong for them; each is there only for a reader who may. */
export interface PersonFixes {
  readonly signin?: Act;
  readonly trim?: Act;
  readonly dept?: Act;
  readonly reread?: Act;
  /** The words of theirs open for this reader. */
  readonly words?: true;
}

export interface PersonPage {
  /** What the page says under the facts: other names, a deputy, a limit they ask past. */
  readonly says: string;
  readonly acts: readonly SheetAct[];
  readonly fixes: PersonFixes;
  /** Why an app of theirs fails, by the tool's id: The sign-in ran out. */
  readonly why: Readonly<Record<string, string>>;
  readonly setup: readonly PersonLine[];
  /** The computers a session of theirs started on, and when it last read its instructions. */
  readonly copies: readonly { readonly machine: string; readonly says: string; readonly asked?: true }[];
  readonly signed: readonly PersonLine[];
  readonly names: readonly PersonLine[];
  readonly places: readonly PersonLine[];
  readonly owns: string;
  /** What their own words are, in a phrase: 2 cards and 1 note. None until the hub counted them. */
  readonly own?: string;
  readonly builders: readonly string[];
  /** Where an agent of theirs may work: nowhere first, then each space, by its slug. */
  readonly at: readonly PersonPick[];
  readonly roster?: Roster;
}

/** One part of what an agent starts with. */
export interface StackPiece {
  readonly layer: StackLayer;
  /** The source of the pane's model it is. */
  readonly source?: string;
  readonly name: string;
  readonly chars: number;
  readonly version?: string;
  /** The words themselves; never those of the person's own, and none of a space the reader may not open. */
  readonly text?: string;
  /** A space's words the reader may not open. */
  readonly shut?: true;
}

export interface PersonStack {
  readonly budget: number;
  readonly total: number;
  readonly parts: readonly StackPiece[];
  /** The entries of the shed its tools come from, broadest first, by the source of the pane's model each is. */
  readonly from: readonly string[];
}

/** A person's own words, opened. */
export interface PersonWords {
  /** The time it was, as people say it. */
  readonly at: string;
  readonly parts: readonly { readonly title: string; readonly text: string }[];
}

/** What one source says, for its sheet: the words, whole, and what an administrator does about it. */
export interface SourcePage {
  readonly texts: readonly { readonly name: string; readonly text?: string; readonly chars: number; readonly sub?: string; readonly href?: string }[];
  readonly acts: readonly Act[];
  /** Asks each computer that still holds the old version, by the person's id. */
  readonly reread: Readonly<Record<string, Act>>;
  readonly roster?: Roster;
}
