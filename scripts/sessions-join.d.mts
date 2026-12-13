/** One call a session made: when it was in flight, in milliseconds, the items it and its answer name, whether a shell made it, and whether it speaks to a hub (a shell call that only names an item may not). */
export interface HubCall {
  from: number;
  to: number;
  readonly keys: Set<string>;
  readonly shell?: boolean;
  readonly speaks?: boolean;
}

/** One session as its transcripts tell it. */
export interface ReadSession {
  readonly run: string;
  readonly title?: string;
  readonly started?: string;
  readonly ended?: string;
  readonly dir?: string;
  readonly spoke: boolean;
  readonly calls: HubCall[];
}

/** A run, or a stretch of one by position, that was a piece of a session. */
export interface Piece {
  readonly part: string;
  readonly first?: number;
  readonly last?: number;
}

/** Events of a run that no one session's hub call explains. */
export interface Left {
  readonly part: string;
  readonly events: number;
  readonly from: string;
  readonly to: string;
}

export interface Placed {
  readonly pieces: Map<string, Piece[]>;
  readonly placed: number;
  /** Placed by a call that names the event's item, and by the only call in flight. */
  readonly named: number;
  readonly alone: number;
  readonly left: Left[];
}

export interface JoinOptions {
  readonly hub: string;
  readonly token: string;
  readonly projects: string;
  readonly days?: number;
  readonly dry?: boolean;
  readonly machine?: string;
  readonly fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  readonly log?: (line: string) => void;
}

export interface JoinTotal {
  readonly sessions: number;
  readonly called: number;
  readonly made: number;
  readonly pieces: number;
  readonly events: number;
  readonly left: Left[];
  readonly refused: string[];
}

export function readSession(run: string, transcripts: readonly string[], hub: string): ReadSession;
export function place(sessions: readonly ReadSession[], parts: readonly { id: string; whole: boolean }[], events: readonly { part: string; position: number; at: string; key: string; was?: string; surface?: string }[], held?: Readonly<Record<string, readonly string[]>>): Placed;
export function joinPast(o: JoinOptions): Promise<JoinTotal>;
