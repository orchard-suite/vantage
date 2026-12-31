/**
 * What a committed write tells the worker, so each of its loops rests
 * until something it follows changed (VAN-3123 point 7). A write tells
 * nobody from inside itself (VAN-3120 point 3): the database layer reads
 * the tables each statement writes, and once the write commits it says
 * only that something moved there, never what. A process tells each
 * notice at most once in `TELL_MS`, the last one never dropped, and no
 * caller waits on it. A notice that is lost costs one loop's slow safety
 * pass, never a change.
 */

/** The channel the hub's workers hear the hub's writes on; the payload names what moved. */
export const WORK_CHANNEL = 'vantage_work';

/** What a notice on the work channel says moved: `jobs` when a write may have queued a job, `drive` when a person's files wait on the worker (files/refresh.ts). */
export type Moved = 'feed' | 'jobs' | 'marks' | 'facts' | 'cells' | 'runs' | 'score' | 'wanted' | 'copy' | 'health' | 'drive' | 'badges';

/** The most often a process tells one notice: the fold's own gap, so a notice sooner would wake nothing sooner. */
export const TELL_MS = 250;

/**
 * The tables whose triggers queue a job (the catalog's marks, the search
 * index's feed): the job loop sleeps until a job is due, so a write here
 * wakes it to read when the new one is. `tell.test.ts` holds this list to
 * the schema's triggers.
 */
export const QUEUES_JOBS: ReadonlySet<string> = new Set([
  'agents', 'bundles', 'decision_registries', 'decisions', 'documents', 'folders', 'glossary_terms', 'grants', 'guest_links', 'item_events', 'item_kinds', 'item_links', 'item_rows', 'job_installs', 'journal_days',
  'listeners', 'person_prefs', 'publications', 'routines', 'run_spend', 'runs', 'saved_queries', 'scopes', 'sources', 'standard_conflicts', 'standard_editions', 'standard_exceptions', 'standing_delegations', 'status_editions',
  'team_members', 'teams', 'things', 'time_labor', 'tokens', 'users', 'voices', 'workspace_mirrors', 'workspaces',
]);

/**
 * The tables each loop follows off the feed: the Inbox's marks read records, conflicts, approvals, access, and spaces
 * (models/desk.ts), an item's kept facts read records, conflicts, runs, sources, citations, kinds, access, and
 * spaces (tracking/item-facts.ts), and the program read's cells read the spaces the facts mark, the scope tree, and
 * each space's place (program/cells.ts).
 */
const FOLLOWS: Readonly<Record<string, readonly Moved[]>> = {
  item_events: ['feed'],
  decisions: ['marks', 'facts'],
  standard_conflicts: ['marks', 'facts'],
  sources: ['marks'],
  publications: ['marks'],
  grants: ['marks', 'facts'],
  team_members: ['marks', 'facts'],
  users: ['marks'],
  workspaces: ['marks', 'facts', 'cells'],
  scopes: ['cells'],
  program_cell_marks: ['cells'],
  item_kinds: ['facts'],
  catalog_runs: ['facts'],
  ship_waits: ['facts'],
  source_runs: ['facts'],
  observed_items: ['facts'],
  links: ['facts'],
  runs: ['runs'],
  journal_turns: ['score'],
  audit: ['badges'],
  sprout_turn_rows: ['badges'],
};

/** One notice: its channel and payload. */
export type Notice = readonly [channel: string, payload: string];

const WRITES = /^\s*(insert|update|delete|merge|with)\b/i;
const WRITTEN = /\b(?:insert\s+into|update|delete\s+from|merge\s+into)\s+(?:only\s+)?"?([a-z_][a-z0-9_]*)/gi;
/** A job queued in the statement itself: the worker's own claims, finishes, and renewals update and delete jobs, and tell nothing. */
const QUEUES = /\binsert\s+into\s+jobs\b/i;

/** The notices a statement's writes call for, once it commits. */
export function noticesOf(text: string): Notice[] {
  if (!WRITES.test(text)) return [];
  const out: Notice[] = [];
  let jobs = QUEUES.test(text);
  for (const m of text.matchAll(WRITTEN)) {
    const table = m[1]!.toLowerCase();
    if (QUEUES_JOBS.has(table)) jobs = true;
    for (const moved of FOLLOWS[table] ?? []) out.push([WORK_CHANNEL, moved]);
  }
  if (jobs) out.push([WORK_CHANNEL, 'jobs']);
  return out;
}

/**
 * Sends a process's tells: each notice at once when it has not gone out
 * in the last `TELL_MS`, else once at the end of that time, however many
 * asked for it meanwhile.
 */
export class Teller {
  private readonly last = new Map<string, number>();
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();
  constructor(
    private readonly send: (channel: string, payload: string) => Promise<unknown>,
    private readonly failed: (err: unknown) => void,
  ) {}

  tell(channel: string, payload = ''): void {
    const key = `${channel}\n${payload}`;
    if (this.waiting.has(key)) return;
    const go = (): void => {
      this.waiting.delete(key);
      this.last.set(key, Date.now());
      this.send(channel, payload).catch(this.failed);
    };
    const wait = (this.last.get(key) ?? -Infinity) + TELL_MS - Date.now();
    if (wait <= 0) return go();
    const timer = setTimeout(go, wait);
    timer.unref?.();
    this.waiting.set(key, timer);
  }

  /** Drops what waits: the database is closing. */
  stop(): void {
    for (const t of this.waiting.values()) clearTimeout(t);
    this.waiting.clear();
  }
}
