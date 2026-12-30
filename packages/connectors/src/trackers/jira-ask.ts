/**
 * How a read of what a team uses in Jira asks: a call Jira may refuse, a
 * count of the tickets a query finds, and a list walked a few at a time.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import type { JiraSource } from './jira.ts';
import type { Unread, UseThing } from './uses.ts';

/** One read's sign-in, project, and time. */
export interface UsesRead {
  readonly ctx: ConnectorContext<JiraSource>;
  readonly base: string;
  readonly headers: Record<string, string>;
  readonly project: { readonly id: string; readonly key: string; readonly name: string };
}

/** The answers that say this account may not, or that there is none. */
export const REFUSED = [400, 401, 403, 404, 405];

/** A GET Jira may refuse. */
export const ask = <T>(r: UsesRead, path: string, accept?: string): Promise<T> => fetchJson<T>(r.ctx, `${r.base}${path}`, { headers: accept ? { ...r.headers, accept } : r.headers, expected: REFUSED });

/** How many tickets a query finds, about; undefined when Jira does not take the query. */
export async function countOf(r: UsesRead, jql: string): Promise<number | undefined> {
  try {
    return (await fetchJson<{ count: number }>(r.ctx, `${r.base}/rest/api/3/search/approximate-count`, { method: 'POST', headers: r.headers, body: JSON.stringify({ jql }), expected: REFUSED })).count;
  } catch (err) {
    if (err instanceof HttpError && REFUSED.includes(err.status)) return undefined;
    throw err;
  }
}

/** Every item through `f`, four at a time, as the site's gate lets them pass. */
export async function eachOf<A, B>(list: readonly A[], f: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array<B>(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, list.length) }, async () => {
      while (next < list.length) {
        const at = next++;
        out[at] = await f(list[at]!);
      }
    }),
  );
  return out;
}

/** What one part holds, before it is named. */
export interface Held {
  readonly things: readonly UseThing[];
  readonly more?: number;
  readonly unread?: Unread;
}
