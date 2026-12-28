/**
 * An act that waits for its person's Send (ORC-0068), as its card shows it:
 * what will go, to whom, the voice it is written in, and how it ended.
 */

/** What a Send card says of an act that waits for its person (ORC-0068): what will go, and to whom. */
export interface HeldAct {
  /** What the act does, in one line. */
  readonly title: string;
  /** Who it reaches, when the act names them. */
  readonly to: readonly string[];
  /** What will go, line by line. */
  readonly lines: readonly string[];
  readonly voice?: VoiceLine;
}

/** Which voice a held message or page is in, and the ones its person may pick in its place (VAN-5097). */
export interface VoiceLine {
  /** `person`: their own voice, in one group's tune. `team`: a space's publishing voice, or the organization's, whose id is empty. */
  readonly kind: 'person' | 'team';
  readonly id: string;
  readonly name: string;
  readonly why: string;
  /** The reader who settled the group: the one another pick moves. */
  readonly who?: string;
  readonly others: readonly { readonly id: string; readonly name: string }[];
}

/** How a held act ended: the person sent it and it went, they cancelled it, or they sent it and it did not go. */
export type ActOutcome = 'sent' | 'cancelled' | 'failed';

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Whether a held act carries what its card draws. */
export function isHeld(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o['title'] === 'string' && strings(o['to']) && strings(o['lines']);
}
