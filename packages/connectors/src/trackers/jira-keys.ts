/**
 * Reads a Jira project issue by issue, by key (VAN-3078). Jira's search
 * answers nothing for an archived project, though each of its issues still
 * reads by its key, so a copy of a closed project walks its keys: PROJ-1,
 * PROJ-2, and on, a few at a time. A key that answers nothing was deleted
 * (or is past the end); a key Jira answers under another key moved to
 * another project and is that project's to copy. The walk stops after a
 * long run of keys that answer nothing past the last one found. It only
 * reads: the project is never restored, and the tracker is never changed.
 */
import { fetchJson, HttpError } from '../connector.ts';
import type { JiraIssue } from '../connectors/jira/client.ts';
import { FIELDS, ticketOf, type Ctx as JiraContext } from './jira.ts';
import type { Ticket } from './ticket.ts';

/** How many keys past the last one found answer nothing before the walk ends. */
export const KEY_GAP = 500;
/** Keys read at once. */
const LANES = 8;

export interface KeyWalk {
  readonly tickets: readonly Ticket[];
  /** The highest key number found. */
  readonly last: number;
  /** Keys up to the last one found that answered nothing: deleted, or hidden from this account. */
  readonly missing: number;
  /** Keys that answered under another project's key: they moved away. */
  readonly moved: number;
  /** The key number the walk stopped at. */
  readonly stoppedAt: number;
}

/** One issue by its key, or undefined when Jira answers that it is not there. */
async function issueByKey(ctx: JiraContext, h: Record<string, string>, key: string): Promise<JiraIssue | undefined> {
  try {
    return await fetchJson<JiraIssue>(ctx, `${ctx.config.url.replace(/\/$/, '')}/rest/api/3/issue/${encodeURIComponent(key)}?fields=${FIELDS.join(',')}`, { headers: h, expected: [404] });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return undefined;
    throw err;
  }
}

/** Walks the project's keys from 1 until `gap` keys in a row past the last one found answer nothing. */
export async function walkJiraKeys(ctx: JiraContext, h: Record<string, string>, opts: { readonly gap?: number } = {}): Promise<KeyWalk> {
  const gap = opts.gap ?? KEY_GAP;
  const project = ctx.config.project;
  const found: Ticket[] = [];
  let last = 0;
  let moved = 0;
  let next = 1;
  while (next - 1 - last < gap) {
    const keys = Array.from({ length: LANES }, (_, i) => next + i);
    const issues = await Promise.all(keys.map((n) => issueByKey(ctx, h, `${project}-${n}`)));
    for (const [i, issue] of issues.entries()) {
      if (!issue) continue;
      const n = keys[i]!;
      last = Math.max(last, n);
      if (issue.key !== `${project}-${n}`) moved++;
      else found.push(await ticketOf(ctx, h, issue));
    }
    next += LANES;
  }
  const missing = last - found.length - moved;
  ctx.log.info('jira project read by key', { project, issues: found.length, last, missing, moved, stoppedAt: next - 1 });
  return { tickets: found, last, missing, moved, stoppedAt: next - 1 };
}
