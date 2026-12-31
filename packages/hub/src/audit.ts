/**
 * The audit log: every write and every guest-link open records who did
 * what, from which surface, to which target.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from './db/db.ts';
import { randomId } from './crypto.ts';
import type { Logger } from './log.ts';

export type Surface = 'browser' | 'api' | 'mcp' | 'cli' | 'worker' | 'guest' | 'system';

export interface AuditEntry {
  readonly orgId: string;
  readonly who: string;
  readonly what: string;
  readonly surface: Surface;
  readonly target: string;
  readonly details?: Record<string, unknown>;
}

/** Who makes a call beside the person: the agent acting for them, the run it belongs to, and a background run's kind and ref (VAN-2009). */
export interface Caller {
  readonly agent?: { readonly id: string };
  readonly run?: string;
  readonly background?: { readonly kind: string; readonly ref: string };
}

const calling = new AsyncLocalStorage<Caller>();

/** Runs `fn` as a call of this caller's: every audit row written inside names its agent and run, whatever the write passes in. */
export function calledBy<T>(caller: Caller | undefined, fn: () => T): T {
  return caller ? calling.run(caller, fn) : fn();
}

/** The caller of the call this runs inside: its agent, run, and run kind; undefined outside a call. */
export const currentCaller = (): Caller | undefined => calling.getStore();

/** The caller's agent, run, and run kind as an audit row and a log line carry them; empty for a person's own act. */
export function callerFields(caller: Caller | undefined = calling.getStore()): { agent?: string; run?: string; runKind?: string } {
  return {
    ...(caller?.agent ? { agent: caller.agent.id } : {}),
    ...(caller?.run ? { run: caller.run } : {}),
    ...(caller?.background ? { runKind: `${caller.background.kind}:${caller.background.ref}` } : {}),
  };
}

/** Writes one audit row, naming the caller's agent and run beside the person; answers what it named. */
export async function auditRow(db: Db, entry: AuditEntry): Promise<ReturnType<typeof callerFields>> {
  const by = callerFields();
  await db.query('insert into audit (id, org_id, who, what, surface, target, details, agent, run, run_kind) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
    randomId(),
    entry.orgId,
    entry.who,
    entry.what,
    entry.surface,
    entry.target,
    JSON.stringify(entry.details ?? {}),
    by.agent ?? null,
    by.run ?? null,
    by.runKind ?? null,
  ]);
  return by;
}

export async function audit(db: Db, log: Logger, entry: AuditEntry): Promise<void> {
  const by = await auditRow(db, entry);
  log.info('audit', { who: entry.who, what: entry.what, surface: entry.surface, target: entry.target, ...by });
}

/**
 * The acts by which a Platform admin looks at one person (VAN-2036 point 6):
 * viewing as them, a day, a transcript, or a Teams chat's words read in that view, their own
 * instructions opened (VAN-2038), and a read of their restricted area (VAN-2023). Each row names that person in
 * `details.about`, and no audit read shows it to them.
 */
export const OVERSIGHT_ACTS = ['view_as.start', 'day.read_as', 'transcript.read_as', 'said.read_as', 'call.read_as', 'meeting.read_as', 'words.read_as', 'restricted.read'] as const;

/** SQL that leaves out of an audit read the oversight rows about its reader; `reader` is the placeholder that holds the reader's id. */
export const unseenBy = (alias: string, reader: string): string => `not (${alias}.what = any('{${OVERSIGHT_ACTS.join(',')}}'::text[]) and ${alias}.details ->> 'about' = ${reader})`;

/** Every audit target that sits in a restricted area: the area itself, and what it holds. */
const IN_AREAS = `select 'workspace:' || w.id from workspaces w where w.kind = 'area' and w.level = 'restricted'
  union all select 'document:' || d.id from documents d join workspaces w on w.id = d.workspace_id where w.kind = 'area' and w.level = 'restricted'
  union all select 'connector:' || s.id from sources s join workspaces w on w.id = s.workspace_id where w.kind = 'area' and w.level = 'restricted'`;

/**
 * SQL that keeps restricted areas out of an audit read (VAN-2039). A
 * Platform admin's read of an area shows to no one: the hub keeps it for an
 * export, never for a page. A reader who may not see areas (`seesAreas`
 * false: anyone below a Platform admin, outside the area's own activity)
 * also sees no act on an area or on a thing in one, and no person's area
 * turned on or off, so no row tells them an area exists.
 */
export function areaRowsSeen(alias: string, seesAreas: boolean): string {
  const reads = `${alias}.what <> 'restricted.read'`;
  if (seesAreas) return reads;
  return `${reads} and not (${alias}.what = 'user.update' and ${alias}.details -> 'area' is not null) and ${alias}.target not in (${IN_AREAS})`;
}

export interface AuditRow {
  readonly id: string;
  readonly who: string;
  readonly what: string;
  readonly surface: string;
  readonly target: string;
  readonly details: Record<string, unknown>;
  readonly agent: string | null;
  readonly run: string | null;
  readonly run_kind: string | null;
  readonly at: Date;
}

/** The audit rows its reader may see, newest first: never an admin's look at the reader (VAN-2036 point 6), and areas only as `seesAreas` lets them (VAN-2039). */
export async function listAudit(db: Db, orgId: string, reader: string, seesAreas: boolean, opts: { target?: string; limit?: number; before?: Date } = {}): Promise<AuditRow[]> {
  const params: unknown[] = [orgId, reader];
  let where = `org_id = $1 and ${unseenBy('audit', '$2')} and ${areaRowsSeen('audit', seesAreas)}`;
  if (opts.target) {
    params.push(`${opts.target}%`);
    where += ` and target like $${params.length}`;
  }
  if (opts.before) {
    params.push(opts.before);
    where += ` and at < $${params.length}`;
  }
  params.push(Math.min(opts.limit ?? 100, 500));
  return db.query<AuditRow>(`select id, who, what, surface, target, details, agent, run, run_kind, at from audit where ${where} order by at desc limit $${params.length}`, params);
}
