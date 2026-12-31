/** Which instructions everybody's agents start with, as the Control room says it (VAN-5048): how long each is and whom it reaches, and never a word of it. Types alone. */

/** The organization's own, the personas, one layer handed out with tools, the spaces', what was given by hand, and people's own words. */
export type SourceKind = 'org' | 'personas' | 'domain' | 'spaces' | 'hand' | 'own';

export interface PaneSource {
  /** `org`, `personas`, `spaces`, `hand`, `own`, or `from:<entry of the shed>`. */
  readonly id: string;
  readonly kind: SourceKind;
  readonly name: string;
  /** Whom it is for, as a sentence starts it: Everyone in Platform. */
  readonly whom: string;
  /** The department it is for, by id, where its people are placed in one. */
  readonly dept?: string;
  /** How far below the organization it is handed out. */
  readonly depth: number;
  /** The characters an agent reads from it; the most of them, where it differs by person. */
  readonly chars: number;
  /** It should say something, and nobody wrote it yet. */
  readonly silent?: true;
  /** It hands out tools or skills, and no instructions. */
  readonly bare?: true;
  readonly version?: number;
  readonly by?: string;
  /** The day it was written, as people say it. */
  readonly on?: string;
  /** The tools that come with it, by id, and its skills by name. */
  readonly tools: readonly string[];
  readonly skills: readonly string[];
  /** Those of its tools the hub turns on by itself for people's own chats, so no builder starts with them. */
  readonly live?: readonly string[];
  /** How many read it, or hold its tools. */
  readonly has: number;
  /** Who should have it, as most of their department does, and does not: by id. */
  readonly miss: readonly string[];
  /** The builders it declares, by name. */
  readonly builders: readonly string[];
}

/** A tool given to somebody by hand, or taken from them: who did it, and the day, where the Toolshed says. */
export interface Pressed {
  readonly tool: string;
  readonly by?: string;
  readonly on?: string;
}

export interface PersonReads {
  /** The sources that reach them, by id, in the order an agent reads them. */
  readonly from: readonly string[];
  readonly persona?: string;
  /** The persona's characters. */
  readonly style: number;
  /** Their own words' characters; null until the hub counted them. */
  readonly own: number | null;
  /** All of it in no space. */
  readonly total: number;
  /** Layers a computer of theirs still holds an old version of. */
  readonly old: readonly { readonly source: string; readonly version: number; readonly machine: string }[];
  readonly taken: readonly Pressed[];
  readonly given: readonly Pressed[];
}

export interface PaneReads {
  /** What a whole stack may hold, in characters. */
  readonly budget: number;
  readonly sources: readonly PaneSource[];
  /** By the person's id. */
  readonly people: Readonly<Record<string, PersonReads>>;
}
