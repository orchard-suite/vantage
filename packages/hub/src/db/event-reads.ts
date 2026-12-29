/**
 * The event log is read by item or by position, never by its content across
 * items (VAN-3122). In tests every statement that reads `item_events` is
 * planned once, on a database whose log looks a busy hub's size to the
 * planner (`test-pool.ts`), and a scan of the log whose index condition names no item
 * and no position fails the statement.
 * A question across items reads a table a worker keeps (VAN-3123).
 */
import { appendFileSync } from 'node:fs';
import type { Db } from './db.ts';

/** Set to a file, the check writes each search there and lets the statement run: a way to list them all. */
const REPORT = process.env['VANTAGE_EVENT_READS_REPORT'];

interface PlanNode {
  readonly 'Node Type': string;
  readonly 'Relation Name'?: string;
  readonly 'Index Name'?: string;
  readonly 'Index Cond'?: string;
  readonly Filter?: string;
  readonly 'Recheck Cond'?: string;
  readonly Plans?: readonly PlanNode[];
}

const LOG = /^item_events(_\d{6})?$/;
const BY_ITEM_OR_POSITION = /\bitem_id\b|\bposition\b/;
/** A filter that starts the scan at a position, or names one, reads by position however the planner walks to it. */
const FROM_POSITION = /"?\bposition"?\s*(>|>=|=)\s*([$('\d]|COALESCE\()|\bitem_id"?\s*=/;

/** A filter that is a position's bound and nothing more: the log read by position up to there, as one that fills a table of its own reads it. */
const TO_POSITION = /^\("?position"? (<|<=) [^()]*\)$/;

/** Whether a scan of one piece of the log reads by item or by position. */
function byItemOrPosition(scan: PlanNode): boolean {
  return BY_ITEM_OR_POSITION.test(scan['Index Cond'] ?? '') || FROM_POSITION.test(scan.Filter ?? '') || TO_POSITION.test(scan.Filter ?? '');
}

/** A node as a scan of the log, with the conditions it reads by; undefined when it is no such scan. */
function logScan(node: PlanNode): PlanNode | undefined {
  if (!node['Relation Name'] || !LOG.test(node['Relation Name']) || !/Scan$/.test(node['Node Type'])) return undefined;
  return node['Node Type'] === 'Bitmap Heap Scan' && node['Recheck Cond'] ? { ...node, 'Index Cond': node['Recheck Cond'] } : node;
}

const describe = (scan: PlanNode): string => `${scan['Node Type']} on ${scan['Relation Name']}${scan['Index Name'] ? ` using ${scan['Index Name']}` : ''}${scan['Index Cond'] ? ` (${scan['Index Cond']})` : ''}${scan.Filter ? ` filtering ${scan.Filter}` : ''}`;

/** A walk of the feed's index (by organization and position), which a limit stops: the log read by position from one end. */
const FEED_WALK = /_org_id_position_idx$/;
/** Nodes a limit reaches through to the scans under them. */
const PASSES_LIMIT = /^(Limit|Append|Merge Append|Result)$/;

/**
 * The scans of the log in a plan that name no item and no position. The
 * pieces of one read are judged together: a piece that holds no rows is
 * planned as a walk of a whole index, so the read is by item when any of
 * its pieces is. A walk of the feed under a limit reads by position.
 */
export function searchesOf(plan: PlanNode): string[] {
  const out: string[] = [];
  const visit = (node: PlanNode, limited: boolean): void => {
    const kids = node.Plans ?? [];
    const under = (node['Node Type'] === 'Limit' || limited) && PASSES_LIMIT.test(node['Node Type']);
    const fine = (scan: PlanNode): boolean => byItemOrPosition(scan) || (under && FEED_WALK.test(scan['Index Name'] ?? ''));
    const pieces = /Append$/.test(node['Node Type']) ? kids.map(logScan).filter((s): s is PlanNode => !!s) : [];
    if (pieces.length) {
      if (!pieces.some(fine)) out.push(...pieces.map(describe));
      for (const k of kids) if (!logScan(k)) visit(k, under);
      return;
    }
    const scan = logScan(node);
    if (scan && !(byItemOrPosition(scan) || (limited && FEED_WALK.test(scan['Index Name'] ?? '')))) out.push(describe(scan));
    // A bitmap heap scan's conditions are its index scans'.
    if (scan?.['Node Type'] === 'Bitmap Heap Scan') return;
    for (const k of kids) visit(k, under);
  };
  visit(plan, false);
  return out;
}

const READS_LOG = /\bitem_events\b/;
/** A statement that only writes events reads nothing of the log; every other statement naming it is planned. */
const WRITES_LOG = /^\s*insert\s+into\s+item_events\b/i;
const PLANNED = /^\s*(select|with|insert|update|delete)\b/i;

/** The first frame outside the database layer: the code that sent the statement. */
function firstCaller(where: Error): string {
  return (where.stack ?? '').split('\n').find((l) => /\/src\//.test(l) && !/\/db\/|\/load\/(loader|work|measure)\.ts|testing\.ts|event-reads/.test(l)) ?? '';
}

/** What each statement was found to be, once in a process: a statement is judged by its text alone. */
const checked = new Map<string, Promise<void>>();
/** The statements found fine: each goes at once from then on, so it still leaves in the turn it was sent in and its trips count true. */
const passed = new Set<string>();

/**
 * A database whose reads of the log are checked. Each distinct statement is
 * planned once in a process, on `plans`: a database no test writes to.
 * The planner prices a read by what the tables and their indexes hold, so a
 * statement planned where a test wrote is judged one way after a quiet test
 * and another after a busy one.
 */
export function eventReadsChecked(db: Db, plans: () => Promise<Db>): Db {
  const check = (text: string, params: readonly unknown[] | undefined, where: Error): Promise<void> => {
    let done = checked.get(text);
    if (!done) {
      done = (async () => {
        const on = await plans();
        const rows = await on.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(`explain (format json) ${text}`, params);
        const found = searchesOf(rows[0]!['QUERY PLAN'][0]!.Plan);
        if (!found.length) return void passed.add(text);
        const why = `reads the event log by content across items (VAN-3122): ${found.join('; ')}\n${text.replace(/\s+/g, ' ').trim()}`;
        if (!REPORT) throw new Error(why);
        const at = firstCaller(where).trim().replace(/.*\/hub\/src\//, '');
        appendFileSync(REPORT, `${JSON.stringify({ at, why })}\n`);
      })();
      checked.set(text, done);
    }
    return done;
  };
  const wrap = (inner: Db): Db => ({
    ...inner,
    async query(text, params) {
      if (READS_LOG.test(text) && PLANNED.test(text) && !WRITES_LOG.test(text) && !passed.has(text)) {
        const where = new Error();
        // A test may read the log any way it likes to see what was written.
        if (!/\.test\.ts:/.test(firstCaller(where))) await check(text, params, where);
      }
      return inner.query(text, params);
    },
    transaction: (fn) => inner.transaction((tx) => fn(wrap(tx))),
  });
  return wrap(db);
}
