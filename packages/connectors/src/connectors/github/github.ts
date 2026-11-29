/**
 * Reads the open pull requests and issues of GitHub repositories (REST,
 * the issues list, which carries both) and reports each as an open item
 * pointed at a fact: every bound entity whose repository fact names the
 * repository shows them. The connector reports no entities of its own.
 *
 * It signs in with a token or as a GitHub App (`app.ts`); an app's token
 * asks only for issues, pull requests, and metadata.
 */
import { z } from 'zod';
import { ITEM_SEVERITIES, type ItemSeverity } from '@vantage/model';
import type { Batch, BatchItem } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { ticketItem, unreadableTicketItem } from '../../tickets.ts';
import { githubSigner, githubSignIn, ONE_SIGN_IN, oneSignIn, type GithubPermissions } from './app.ts';

const SeveritySchema = z.enum(ITEM_SEVERITIES);

export const GithubConfigSchema = z
  .object({
    url: z.string().url().default('https://api.github.com').describe('API base URL; a GitHub Enterprise server is https://host/api/v3'),
    ...githubSignIn,
    repositories: z.array(z.string().regex(/^[^/\s]+\/[^/\s]+$/, 'owner/name')).default([]).describe('Repositories as owner/name'),
    tickets: z.array(z.string().regex(/^[^/\s]+\/[^/\s#]+#\d+$/, 'owner/name#n')).default([]).describe('Filled by the hub: the issues items name, as owner/name#n'),
    fact: z.string().min(1).default('repository').describe('The fact that names a repository on observed entities, as owner/name or its URL'),
    pulls: z.boolean().default(true).describe('Report open pull requests'),
    issues: z.boolean().default(true).describe('Report open issues'),
    severities: z.record(z.string(), SeveritySchema).default({}).describe('Label name to severity; a label named for a severity (critical, high, medium, low, info) counts too'),
  })
  .strict()
  .refine(oneSignIn, ONE_SIGN_IN);

export type GithubConfig = z.output<typeof GithubConfigSchema>;

interface GithubIssue {
  number: number;
  title: string;
  html_url: string;
  updated_at: string;
  draft?: boolean;
  labels: (string | { name?: string })[];
  pull_request?: unknown;
}

/** The next page from a Link header, when there is one. */
export function nextLink(link: string | null): string | undefined {
  return link?.split(',').map((p) => /<([^>]+)>;\s*rel="next"/.exec(p)?.[1]).find((u) => u !== undefined);
}

function severityOf(config: GithubConfig, labels: GithubIssue['labels']): ItemSeverity | undefined {
  const own = new Map(Object.entries(config.severities).map(([k, v]) => [k.toLowerCase(), v]));
  let worst: number | undefined;
  for (const l of labels) {
    const name = (typeof l === 'string' ? l : (l.name ?? '')).toLowerCase();
    const s = own.get(name) ?? (ITEM_SEVERITIES as readonly string[]).find((x) => x === name);
    if (s !== undefined) worst = Math.min(worst ?? ITEM_SEVERITIES.length, ITEM_SEVERITIES.indexOf(s as ItemSeverity));
  }
  return worst === undefined ? undefined : ITEM_SEVERITIES[worst];
}

function itemOf(config: GithubConfig, repo: string, i: GithubIssue): BatchItem {
  const pr = i.pull_request !== undefined;
  const severity = severityOf(config, i.labels);
  return {
    id: `${repo}#${i.number}`,
    kind: pr ? 'pr' : 'issue',
    title: `#${i.number} ${i.title}`,
    url: i.html_url,
    ...(severity !== undefined ? { severity } : {}),
    status: pr && i.draft ? 'draft' : 'open',
    updated: new Date(i.updated_at).toISOString(),
    target: { fact: config.fact, value: repo },
  };
}

/** What reading open issues and pull requests needs, and nothing more. */
export const GITHUB_PERMISSIONS: GithubPermissions = { issues: 'read', pull_requests: 'read', metadata: 'read' };

/** The issues items name that are still open, each read on its own; one GitHub will not show (gone, or out of the app's reach) is reported as unreadable, never as closed. */
async function openTickets(ctx: ConnectorContext<GithubConfig>, base: string, signer: Awaited<ReturnType<typeof githubSigner>>): Promise<BatchItem[]> {
  const items: BatchItem[] = [];
  let unreadable = 0;
  for (const key of ctx.config.tickets) {
    const [repo, n] = key.split('#') as [string, string];
    const url = `${base}/repos/${repo}/issues/${n}`;
    const res = await ctx.fetch(url, { headers: await signer(repo), signal: ctx.signal });
    if (res.status === 404 || res.status === 410) {
      ctx.log.warn('github cannot read ticket', { ticket: key, status: res.status });
      unreadable++;
      items.push(unreadableTicketItem(key, undefined, String(res.status)));
      continue;
    }
    if (!res.ok) throw new HttpError(res.status, url, await res.text());
    const i = (await res.json()) as GithubIssue & { state: string };
    if (i.state === 'open') items.push(ticketItem(key, i.title, i.html_url, 'open', new Date(i.updated_at).toISOString()));
  }
  ctx.log.info('github tickets read', { tickets: ctx.config.tickets.length, open: items.length - unreadable, unreadable });
  return items;
}

export const githubConnector: Connector<GithubConfig> = {
  id: 'github',
  configSchema: GithubConfigSchema,
  readTickets: (config, keys) => ({ ...config, tickets: [...new Set([...config.tickets, ...keys.filter((k) => /^[^/\s]+\/[^/\s#]+#\d+$/.test(k))])] }),
  async *discover(ctx: ConnectorContext<GithubConfig>): AsyncIterable<Batch> {
    const { config, log } = ctx;
    const base = config.url.replace(/\/$/, '');
    const signer = await githubSigner(ctx, base, GITHUB_PERMISSIONS);
    for (const repo of config.repositories) {
      const headers = await signer(repo);
      const items: BatchItem[] = [];
      let url: string | undefined = `${base}/repos/${repo}/issues?state=open&per_page=100`;
      let pages = 0;
      while (url !== undefined) {
        log.debug('http request', { url, method: 'GET' });
        const res = await ctx.fetch(url, { headers, signal: ctx.signal });
        if (!res.ok) {
          log.error('http request failed', { url, status: res.status });
          throw new HttpError(res.status, url, await res.text());
        }
        pages++;
        for (const i of (await res.json()) as GithubIssue[]) {
          const pr = i.pull_request !== undefined;
          if (pr ? config.pulls : config.issues) items.push(itemOf(config, repo, i));
        }
        url = nextLink(res.headers.get('link'));
      }
      log.info('github repository read', { repository: repo, pages, pulls: items.filter((i) => i.kind === 'pr').length, issues: items.filter((i) => i.kind === 'issue').length });
      yield { source: 'github', observed: ctx.now().toISOString(), partial: true, entities: [], relations: [], items };
    }
    if (config.tickets.length) yield { source: 'github', observed: ctx.now().toISOString(), partial: true, entities: [], relations: [], items: await openTickets(ctx, base, signer) };
  },
};
