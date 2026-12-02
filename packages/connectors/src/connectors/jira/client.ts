/**
 * The Jira Cloud client the jira connector and the jira tracker reader
 * share: how a token signs in, and the enhanced JQL search (REST v3),
 * page by page by its page token. Every call goes through the site's
 * gate (`siteFetch`): a run waits out a busy site instead of failing, and
 * the runs of one process that read one site slow down together.
 */
import { siteFetch } from '../../backoff.ts';
import { fetchJson, type ConnectorContext } from '../../connector.ts';

/** The context with its fetch through the site's gate; a context already gated is answered as it is. */
export function jiraSite<C extends { readonly url: string }>(ctx: ConnectorContext<C>): ConnectorContext<C> {
  const fetch = siteFetch(ctx.fetch, ctx.config.url, ctx);
  return fetch === ctx.fetch ? ctx : { ...ctx, fetch };
}

export interface JiraSignIn {
  readonly email?: string | undefined;
  readonly token: string;
}

/** The headers every call carries: basic auth with an email, a bearer token without one. */
export async function jiraHeaders(ctx: Pick<ConnectorContext, 'secrets'>, s: JiraSignIn): Promise<Record<string, string>> {
  const token = await ctx.secrets(s.token);
  const authorization = s.email !== undefined ? `Basic ${btoa(`${s.email}:${token}`)}` : `Bearer ${token}`;
  return { authorization, accept: 'application/json', 'content-type': 'application/json' };
}

export interface JiraIssue {
  /** Jira's own id: the change log is read by it. */
  id?: string;
  key: string;
  fields: Record<string, unknown> & {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    priority?: { name?: string } | null;
    updated?: string;
    labels?: string[];
  };
}

interface SearchResponse {
  issues: JiraIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

/** Every page a JQL query answers, one page at a time. */
export async function* searchJql(ctx: Pick<ConnectorContext, 'fetch' | 'signal' | 'log'>, base: string, headers: Record<string, string>, q: { jql: string; fields: readonly string[]; pageSize: number }): AsyncIterable<JiraIssue[]> {
  let nextPageToken: string | undefined;
  do {
    const body = { jql: q.jql, fields: [...new Set(q.fields)], maxResults: q.pageSize, ...(nextPageToken !== undefined ? { nextPageToken } : {}) };
    const page = await fetchJson<SearchResponse>(ctx, `${base.replace(/\/$/, '')}/rest/api/3/search/jql`, { method: 'POST', headers, body: JSON.stringify(body) });
    yield page.issues;
    nextPageToken = page.isLast === true ? undefined : page.nextPageToken;
  } while (nextPageToken !== undefined);
}
