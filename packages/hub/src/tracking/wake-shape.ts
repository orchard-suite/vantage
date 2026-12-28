/**
 * The shapes of a wake (ORC-1021). A session that waits resumes when its
 * wait ends: the event that made the wait keeps the agent run that made
 * it, the item keeps that run as its waiter, and the wake names the run,
 * its session, and the seat it sits in, beside the item.
 */

/** Who made a wait, stamped on the event that made it: the agent run, its agent, and the person it acts for. */
export interface WaitBy {
  readonly run: string;
  readonly agentId: string;
  readonly userId: string;
}

/** The agent run whose act made an item's newest wait, and when. */
export interface Waiter extends WaitBy {
  readonly at: string;
}

/**
 * An answer that waits for the agent that asked (VAN-3146): that agent
 * and the person it acts for, or neither when the hub asked, and then the
 * owner's agents read it. The next claim reads it, and it ends.
 */
export interface AnswerFor {
  readonly agentId: string | null;
  readonly userId: string | null;
  readonly at: string;
  /** The person whose answer starts a new session on the item when none that asked resumes it (answer-go.ts); spent once the item is started. */
  readonly go?: string;
}

/** An answer once the item is started: it still waits to be read, and starts nothing more. */
export const spentGo = (a: AnswerFor | null): AnswerFor | null => (a ? { agentId: a.agentId, userId: a.userId, at: a.at } : null);

/**
 * Where a run sits, as its bridge says it: the machine, the app it runs
 * in, that app's own session id, a desktop app's thread, and the folder
 * the session started in. A listener on that machine resumes it by these.
 */
export interface Seat {
  readonly machine?: string | undefined;
  readonly app?: string | undefined;
  readonly session?: string | undefined;
  readonly thread?: string | undefined;
  readonly dir?: string | undefined;
}

/** The wake: the wait the run made ended, and only that run's session may claim the item until `until`, or while it may still resume. */
export interface Woke extends WaitBy {
  readonly session?: string | undefined;
  readonly seat?: Seat;
  readonly until: string;
  /** What the resumed session hears, when a person sent it back to work it left (VANW-2152). */
  readonly words?: string;
  /** How the waits ended, in a line, which the session hears with the wake. */
  readonly how?: string;
  /** The wait has not ended: a thing a step watches changed where the hub cannot read it, so the session tries now, and still waits when its try fails. */
  readonly hint?: true;
}

/** How a claim after a wake took the item: the session that waited resumed it, or a new one took it once that one was gone. */
export interface WakeAfter {
  readonly run: string;
  readonly how: 'resumed' | 'taken';
}

/** How long after a wake only the waiting session may claim the item, when nothing says it may still resume. */
export const WAKE_HOLD_MINUTES = 10;
/** How long a beating run may go unheard before it is lost: three beats of the bridge. It lives here, with no imports, so the wake's SQL can read it while the liveness module loads. */
export const LOST_SECONDS = 45;

/** The SQL that says a run's claim no longer holds though its end has not come: the run ended, or it beats and went unheard. `r` is the run's row. */
export const RUN_GONE_SQL = `(r.ended is not null or (r.beats and greatest(r.seen_at, r.last_at) < now() - make_interval(secs => ${LOST_SECONDS})))`;

/** The longest a wake holds an item for a session that still beats, or whose machine sleeps with a listener. */
export const WAKE_HOLD_DAYS = 2;
