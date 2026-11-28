/**
 * Reads a GitHub repository's issues for an import (REST): every issue,
 * open and closed, with its comments, labels, assignees, milestone, and
 * type, its sub-issues where it has them, and the issues it is blocked by.
 * Pull requests are not tickets and are left out. A key is owner/name#n.
 */
import { z } from 'zod';
import { HttpError, type ConnectorContext } from '../connector.ts';
import { nextLink } from '../connectors/github/github.ts';
import { isoOf, withInverses, type Ticket, type TicketLink, type TicketValue, type TrackerReader } from './ticket.ts';

export const GithubIssuesSourceSchema = z
  .object({
    url: z.string().url().default('https://api.github.com').describe('API base URL; a GitHub Enterprise server is https://host/api/v3'),
    repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/, 'owner/name'),
    token: z.string().min(1).optional().describe('Secret reference for a token that reads the repository; on a laptop, the path of the file that holds it'),
  })
  .strict();

export type GithubIssuesSource = z.output<typeof GithubIssuesSourceSchema>;

interface GhUser {
  login: string;
}

interface GhIssue {
  number: number;
  title: string;
  body?: string | null;
  html_url: string;
  state: 'open' | 'closed';
  state_reason?: string | null;
  created_at: string;
  updated_at?: string;
  closed_at?: string | null;
  user?: GhUser | null;
  labels: (string | { name?: string })[];
  assignees?: GhUser[];
  milestone?: { title: string } | null;
  type?: { name: string } | null;
  pull_request?: unknown;
  sub_issues_summary?: { total: number };
  issue_dependencies_summary?: { blocked_by: number };
}

type Ctx = ConnectorContext<GithubIssuesSource>;

async function headersOf(ctx: Ctx): Promise<Record<string, string>> {
  const h: Record<string, string> = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (ctx.config.token !== undefined) h['authorization'] = `Bearer ${await ctx.secrets(ctx.config.token)}`;
  return h;
}

/** Every row of a list, following the Link header. */
async function listed<T>(ctx: Ctx, h: Record<string, string>, first: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = first;
  while (url !== undefined) {
    ctx.log.debug('http request', { url, method: 'GET' });
    const res = await ctx.fetch(url, { headers: h, signal: ctx.signal });
    if (!res.ok) throw new HttpError(res.status, url, await res.text());
    out.push(...((await res.json()) as T[]));
    url = nextLink(res.headers.get('link'));
  }
  return out;
}

/** owner/name#n of an issue, from its page's address. */
export function keyOfUrl(url: string): string | undefined {
  const m = /github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)/.exec(url) ?? /\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)/.exec(url);
  return m ? `${m[1]}#${m[2]}` : undefined;
}

function stateOf(i: GhIssue): string {
  if (i.state === 'open') return 'open';
  if (i.state_reason === 'not_planned') return 'not planned';
  if (i.state_reason === 'duplicate') return 'duplicate';
  return 'closed';
}

function fieldsOf(i: GhIssue): Record<string, TicketValue> {
  const labels = i.labels.map((l) => (typeof l === 'string' ? l : (l.name ?? ''))).filter(Boolean);
  return {
    State: { type: 'choice', values: [stateOf(i)] },
    ...(labels.length ? { Labels: { type: 'choice', values: labels } } : {}),
    ...(i.assignees?.length ? { Assignees: { type: 'people', people: i.assignees.map((a) => ({ login: a.login })) } } : {}),
    ...(i.milestone ? { Milestone: { type: 'choice', values: [i.milestone.title] } } : {}),
    ...(i.type ? { Type: { type: 'choice', values: [i.type.name] } } : {}),
  };
}

async function ticketOf(ctx: Ctx, h: Record<string, string>, repo: string, i: GhIssue): Promise<Ticket> {
  const base = `${ctx.config.url.replace(/\/$/, '')}/repos/${repo}/issues/${i.number}`;
  const comments = await listed<{ id: number; body?: string | null; created_at: string; user?: GhUser | null }>(ctx, h, `${base}/comments?per_page=100`);
  const links: TicketLink[] = [];
  if ((i.sub_issues_summary?.total ?? 0) > 0) {
    for (const s of await listed<{ html_url: string }>(ctx, h, `${base}/sub_issues?per_page=100`)) {
      const key = keyOfUrl(s.html_url);
      if (key) links.push({ type: 'parent-for', key });
    }
  }
  if ((i.issue_dependencies_summary?.blocked_by ?? 0) > 0) {
    for (const b of await listed<{ html_url: string }>(ctx, h, `${base}/dependencies/blocked_by?per_page=100`)) {
      const key = keyOfUrl(b.html_url);
      if (key) links.push({ type: 'depends-on', key });
    }
  }
  return {
    key: `${repo}#${i.number}`,
    url: i.html_url,
    title: i.title,
    body: i.body ?? '',
    created: isoOf(i.created_at),
    ...(i.updated_at ? { updated: isoOf(i.updated_at) } : {}),
    ...(i.closed_at ? { resolved: isoOf(i.closed_at) } : {}),
    ...(i.user ? { reporter: { login: i.user.login } } : {}),
    fields: fieldsOf(i),
    links,
    comments: comments.filter((c) => c.body?.trim()).map((c) => ({ id: String(c.id), ...(c.user ? { author: { login: c.user.login } } : {}), at: isoOf(c.created_at), text: c.body! })),
    attachments: [],
  };
}

export const githubIssuesReader: TrackerReader<GithubIssuesSource> = {
  id: 'github',
  sourceSchema: GithubIssuesSourceSchema,
  fields: { state: 'State', type: 'Type', owner: 'Assignees' },
  describe: (s) => `GitHub issues of ${s.repo}`,
  async *read(ctx) {
    const h = await headersOf(ctx);
    const repo = ctx.config.repo;
    const issues = (await listed<GhIssue>(ctx, h, `${ctx.config.url.replace(/\/$/, '')}/repos/${repo}/issues?state=all&per_page=100`)).filter((i) => i.pull_request === undefined);
    const read: Ticket[] = [];
    for (const i of issues) read.push(await ticketOf(ctx, h, repo, i));
    ctx.log.info('github issues read', { repository: repo, issues: read.length });
    yield* withInverses(read);
  },
  // An issue's pictures are links in its body; the API lists no files to bring across.
  async download(_ctx, a) {
    throw new Error(`GitHub issues carry no attachments; ${a.name} stays a link in the body`);
  },
};
