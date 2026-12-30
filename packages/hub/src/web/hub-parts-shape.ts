/**
 * What the hub's own parts say of themselves (VAN-5048): each part with its
 * one number and its health, and what one of them needs of an admin. Shapes
 * alone.
 */
import type { SystemRole } from '../auth/principal.ts';
import type { AdminPage } from './settings-model.ts';

export type BoxId = 'connectors' | 'agents' | 'tokens' | 'door' | 'index' | 'database' | 'files' | 'jobs' | 'notices' | 'publications' | 'records';

/** A part's health: answering, worth a look, broken, or not set up. */
export type Tone = 'ok' | 'warn' | 'bad' | 'idle';

/** A page an admin opens to act. */
export interface Room {
  readonly label: string;
  readonly href: string;
  /** The room of the roles table it is in (VAN-2034): who acts there acts on it. */
  readonly page: AdminPage;
  /** A role it needs past the room's own, when the act reaches content: only a Platform admin takes it. */
  readonly role?: SystemRole;
}

/** What a part says is wrong: a sentence, what stands under it, and the act that fixes it. */
export interface Issue {
  readonly title: string;
  readonly detail: string;
  readonly act: Room;
  /** What the act leads to, said before it runs. */
  readonly result: string;
  /** A wait the Inbox already holds one ask each for (an approval), so the Admin lane leaves it out. */
  readonly gated?: true;
}

export interface HubBox {
  readonly id: BoxId;
  /** The one number. */
  readonly n: string;
  readonly small: string;
  readonly tone: Tone;
  readonly status: string;
  readonly issue?: Issue;
  /** What its sheet says first, and the lines under it. */
  readonly lead: string;
  readonly lines: readonly { readonly text: string; readonly note?: string; readonly tone?: Tone }[];
}

export interface Need extends Omit<Issue, 'act'> {
  /** What it is about, steady while its cause lasts: a part's id, or a governance finding's kind and subject. */
  readonly id: string;
  readonly tone: 'bad' | 'warn';
  readonly act?: Room;
}
