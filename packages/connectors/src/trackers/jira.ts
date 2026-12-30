/**
 * Reads a Jira Cloud project for an import, with the jira connector's own
 * client: every issue by JQL, with its fields, links, parent, comments,
 * attachments, and change log (VAN-3090). Jira writes rich text as a document tree (ADF); the
 * reader turns it into Markdown. Every entry reads through the site's gate
 * (`jiraSite`), so a busy site is waited out, not a failed run.
 */
import { z } from 'zod';
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { mediaType } from '../media-type.ts';
import { jiraHeaders, jiraSite, searchJql, type JiraIssue } from '../connectors/jira/client.ts';
import { HISTORY_CHANGES_MAX, historyValue, isoOf, linkTypeOf, withInverses, type FilledTicket, type Ticket, type TicketHistory, type TicketLink, type TicketPerson, type TicketValue, type TrackerReader } from './ticket.ts';
import { extraValue, NO_EXTRA, resolveFields, siteFields, type ExtraFields } from './jira-fields.ts';

/** The most fields a source names beyond the usual ones: room for a mapping that places every custom field a busy site has. */
export const FIELDS_MAX = 500;

export const JiraSourceSchema = z
  .object({
    url: z.string().url().describe('Site base URL, for example https://example.atlassian.net'),
    project: z.string().min(1).describe('The project key, for example SHOP'),
    email: z.string().min(1).optional().describe('Account the API token belongs to; with it the token goes as basic auth'),
    token: z.string().min(1).describe('Secret reference for the API token; on a laptop, the path of the file that holds it'),
    pageSize: z.number().int().min(1).max(100).default(50),
    fields: z
      .union([z.array(z.string().min(1)).max(FIELDS_MAX), z.literal('custom')])
      .optional()
      .describe('Fields to read beyond the usual ones, each by its display name or as customfield_NNNNN; custom reads every custom field, for a starter mapping'),
  })
  .strict();

export type JiraSource = z.output<typeof JiraSourceSchema>;

interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
}

/** Markdown for a Jira rich-text document: paragraphs, headings, lists, code, mentions, and pictures by name. */
export function adfText(doc: unknown): string {
  if (typeof doc === 'string') return doc;
  const walk = (n: AdfNode, depth = 0): string => {
    const inner = (sep = ''): string => (n.content ?? []).map((c) => walk(c, depth)).join(sep);
    switch (n.type) {
      case 'text':
        return n.text ?? '';
      case 'hardBreak':
        return '\n';
      case 'mention':
        return String(n.attrs?.['text'] ?? '@someone');
      case 'paragraph':
        return `${inner()}\n\n`;
      case 'heading':
        return `${'#'.repeat(Number(n.attrs?.['level'] ?? 1))} ${inner()}\n\n`;
      case 'bulletList':
      case 'orderedList':
        return `${(n.content ?? []).map((li, i) => `${'  '.repeat(depth)}${n.type === 'orderedList' ? `${i + 1}.` : '-'} ${(li.content ?? []).map((c) => walk(c, depth + 1)).join('').trim()}`).join('\n')}\n\n`;
      case 'codeBlock':
        return `\`\`\`\n${inner()}\n\`\`\`\n\n`;
      case 'media':
        return `![](${String(n.attrs?.['alt'] ?? n.attrs?.['id'] ?? '')})`;
      default:
        return inner();
    }
  };
  return doc && typeof doc === 'object' ? walk(doc as AdfNode).trim() : '';
}

/** An Atlassian account as Jira and Confluence answer it. */
export interface AtlassianUser {
  accountId?: string;
  emailAddress?: string;
  displayName?: string;
  /** `app` for an app's own account, such as Jira's automation: the tracker's own changes, never a person's. */
  accountType?: string;
}

/** An Atlassian account as a ticket's person: the one shape every Atlassian mirror sends, so the hub matches it the same way. */
export const atlassianPerson = (u: AtlassianUser | null | undefined): TicketPerson | undefined =>
  u ? { ...(u.accountId ? { login: u.accountId } : {}), ...(u.emailAddress ? { email: u.emailAddress } : {}), ...(u.displayName ? { name: u.displayName } : {}), ...(u.accountType === 'app' ? { system: true as const } : {}) } : undefined;

const FIELDS = ['summary', 'description', 'status', 'issuetype', 'priority', 'assignee', 'reporter', 'created', 'updated', 'resolutiondate', 'statuscategorychangedate', 'labels', 'components', 'duedate', 'parent', 'issuelinks', 'comment', 'attachment', 'fixVersions', 'versions', 'timeoriginalestimate', 'timeestimate', 'timespent'];

/**
 * Each field a Jira ticket carries, by the name the mapping knows it by, and
 * the shape of its value. A field with several values (Labels, Components,
 * the versions) is a choice with every value, in Jira's order; a time field
 * is a period, read from Jira's seconds.
 */
export const JIRA_FIELDS = {
  Status: 'choice',
  'Issue Type': 'choice',
  Priority: 'choice',
  Assignee: 'people',
  Labels: 'choice',
  Components: 'choice',
  'Fix Versions': 'choice',
  'Affects Versions': 'choice',
  'Due Date': 'date',
  'Original Estimate': 'period',
  'Remaining Estimate': 'period',
  'Time Spent': 'period',
} as const satisfies Readonly<Record<string, TicketValue['type']>>;

/** Jira's own id of each field it always carries, as a read that asks for only some of them names it. */
const FIELD_IDS: Readonly<Record<keyof typeof JIRA_FIELDS, string>> = {
  Status: 'status',
  'Issue Type': 'issuetype',
  Priority: 'priority',
  Assignee: 'assignee',
  Labels: 'labels',
  Components: 'components',
  'Fix Versions': 'fixVersions',
  'Affects Versions': 'versions',
  'Due Date': 'duedate',
  'Original Estimate': 'timeoriginalestimate',
  'Remaining Estimate': 'timeestimate',
  'Time Spent': 'timespent',
};

/** The Jira field each time field reads, in seconds. */
const SECONDS = { 'Original Estimate': 'timeoriginalestimate', 'Remaining Estimate': 'timeestimate', 'Time Spent': 'timespent' } as const;
/** The Jira field each list of named things reads. */
const NAMED = { Components: 'components', 'Fix Versions': 'fixVersions', 'Affects Versions': 'versions' } as const;

interface IssueLink {
  type: { inward: string; outward: string; name: string };
  inwardIssue?: { key: string };
  outwardIssue?: { key: string };
}

interface JiraComment {
  id: string;
  author?: AtlassianUser;
  body?: unknown;
  created: string;
}

function fieldsOf(f: JiraIssue['fields'], extra: ExtraFields): Record<string, TicketValue> {
  const out: Record<string, TicketValue> = {};
  const name = (v: unknown): string | undefined => (v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : undefined);
  const status = name(f['status']);
  if (status) out['Status'] = { type: 'choice', values: [status] };
  const type = name(f['issuetype']);
  if (type) out['Issue Type'] = { type: 'choice', values: [type] };
  const priority = name(f['priority']);
  if (priority) out['Priority'] = { type: 'choice', values: [priority] };
  const assignee = atlassianPerson(f['assignee'] as AtlassianUser | null);
  if (assignee) out['Assignee'] = { type: 'people', people: [assignee] };
  if (f.labels?.length) out['Labels'] = { type: 'choice', values: f.labels };
  for (const [field, key] of Object.entries(NAMED)) {
    const values = ((f[key] as unknown[] | undefined) ?? []).flatMap((c) => name(c) ?? []);
    if (values.length) out[field] = { type: 'choice', values };
  }
  if (typeof f['duedate'] === 'string') out['Due Date'] = { type: 'date', date: f['duedate'] };
  for (const [field, key] of Object.entries(SECONDS)) {
    const seconds = f[key];
    if (typeof seconds === 'number') out[field] = { type: 'period', minutes: Math.round(seconds / 60) };
  }
  for (const x of extra.read) {
    const v = extraValue(f[x.id], x.type, adfText);
    if (v) out[x.as] = v;
  }
  return out;
}

function linksOf(f: JiraIssue['fields']): TicketLink[] {
  const out: TicketLink[] = [];
  const parent = (f['parent'] as { key?: string } | undefined)?.key;
  if (parent) out.push({ type: 'subtask-of', key: parent });
  for (const l of (f['issuelinks'] as IssueLink[] | undefined) ?? []) {
    const other = l.outwardIssue ?? l.inwardIssue;
    const type = linkTypeOf(l.outwardIssue ? l.type.outward : l.type.inward) ?? (/relate/i.test(l.type.name) ? 'relates' : undefined);
    if (other && type) out.push({ type, key: other.key });
  }
  return out;
}

/** The versions the issue names, by id: the ones it is to ship in and the ones it was found in. */
function versionIdsOf(f: JiraIssue['fields']): Pick<Ticket, 'versions'> {
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((x: { id?: unknown } | null) => (x && (typeof x.id === 'string' || typeof x.id === 'number') ? [String(x.id)] : [])) : []);
  const fixes = ids(f['fixVersions']);
  const affects = ids(f['versions']);
  return fixes.length || affects.length ? { versions: { ...(fixes.length ? { fixes } : {}), ...(affects.length ? { affects } : {}) } } : {};
}

type Ctx = ConnectorContext<JiraSource>;

async function commentsOf(ctx: Ctx, h: Record<string, string>, i: JiraIssue): Promise<JiraComment[]> {
  const c = i.fields['comment'] as { comments?: JiraComment[]; total?: number } | undefined;
  const got = [...(c?.comments ?? [])];
  while (got.length < (c?.total ?? 0)) {
    const page = await fetchJson<{ comments: JiraComment[] }>(ctx, `${ctx.config.url.replace(/\/$/, '')}/rest/api/3/issue/${encodeURIComponent(i.key)}/comment?startAt=${got.length}&maxResults=100`, { headers: h });
    if (!page.comments.length) break;
    got.push(...page.comments);
  }
  return got;
}

interface JiraHistory {
  id: string;
  author?: AtlassianUser;
  /** An ISO time, or milliseconds since the epoch from the bulk read. */
  created: string | number;
  /** Jira's own words for each value; not always a string, so each is checked. */
  items?: { field: string; fromString?: unknown; toString?: unknown }[];
}

/** Jira's words for the system fields its change log and its rules name by id. */
export const JIRA_FIELD_NAMES: Readonly<Record<string, string>> = {
  summary: 'Summary',
  description: 'Description',
  status: 'Status',
  resolution: 'Resolution',
  assignee: 'Assignee',
  reporter: 'Reporter',
  priority: 'Priority',
  duedate: 'Due date',
  labels: 'Labels',
  issuetype: 'Issue Type',
  timeoriginalestimate: 'Original Estimate',
  timeestimate: 'Remaining Estimate',
  timespent: 'Time Spent',
  WorklogId: 'Worklog',
};

/** One change log entry as a ticket keeps it. */
function historyOf(c: JiraHistory): TicketHistory {
  const by = atlassianPerson(c.author);
  return {
    id: c.id,
    ...(by ? { by } : {}),
    at: typeof c.created === 'number' ? new Date(c.created).toISOString() : isoOf(c.created),
    changes: (c.items ?? []).slice(0, HISTORY_CHANGES_MAX).map((x) => {
      const from = historyValue(x.fromString);
      const to = historyValue(x.toString);
      return { field: JIRA_FIELD_NAMES[x.field] ?? x.field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) };
    }),
  };
}

/** Issues one change log read takes. */
const CHANGELOG_ISSUES = 100;

/**
 * The change log of each issue, by issue id, oldest first, read in bulk a
 * hundred issues at a time. A site that will not answer it gives none, and
 * the tickets carry no history rather than fail the run.
 */
async function historiesOf(ctx: Ctx, h: Record<string, string>, issues: readonly JiraIssue[]): Promise<Map<string, TicketHistory[]> | undefined> {
  const ids = issues.flatMap((i) => (i.id ? [i.id] : []));
  const out = new Map<string, TicketHistory[]>(ids.map((id) => [id, []]));
  try {
    for (let at = 0; at < ids.length; at += CHANGELOG_ISSUES) {
      let next: string | undefined;
      do {
        const body = { issueIdsOrKeys: ids.slice(at, at + CHANGELOG_ISSUES), maxResults: 1000, ...(next !== undefined ? { nextPageToken: next } : {}) };
        const page = await fetchJson<{ issueChangeLogs?: { issueId: string; changeHistories?: JiraHistory[] }[]; nextPageToken?: string }>(ctx, `${ctx.config.url.replace(/\/$/, '')}/rest/api/3/changelog/bulkfetch`, { method: 'POST', headers: h, body: JSON.stringify(body) });
        for (const l of page.issueChangeLogs ?? []) out.get(l.issueId)?.push(...(l.changeHistories ?? []).map(historyOf));
        next = page.nextPageToken;
      } while (next !== undefined);
    }
  } catch (err) {
    if (!(err instanceof HttpError) || ![400, 403, 404].includes(err.status)) throw err;
    ctx.log.warn('jira change log not read', { project: ctx.config.project, status: err.status });
    return undefined;
  }
  for (const list of out.values()) list.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

/** The tickets for one page of issues, with the page's change logs read in one go. */
async function ticketsOf(ctx: Ctx, h: Record<string, string>, issues: readonly JiraIssue[], extra: ExtraFields): Promise<Ticket[]> {
  const logs = await historiesOf(ctx, h, issues);
  const out: Ticket[] = [];
  for (const i of issues) out.push(await ticketOf(ctx, h, i, extra, logs && i.id ? logs.get(i.id) : undefined));
  return out;
}

async function ticketOf(ctx: Ctx, h: Record<string, string>, i: JiraIssue, extra: ExtraFields, history: readonly TicketHistory[] | undefined): Promise<Ticket> {
  const f = i.fields;
  const reporter = atlassianPerson(f['reporter'] as AtlassianUser | null);
  // A status in the done category is closed even when the workflow sets no resolution.
  const resolved = [f['resolutiondate'], ...(f.status?.statusCategory?.key === 'done' ? [f['statuscategorychangedate'], f.updated] : [])].find((v) => typeof v === 'string');
  return {
    key: i.key,
    url: `${ctx.config.url.replace(/\/$/, '')}/browse/${i.key}`,
    title: f.summary ?? i.key,
    body: adfText(f['description']),
    created: isoOf(String(f['created'])),
    ...(f.updated ? { updated: isoOf(f.updated) } : {}),
    ...(typeof resolved === 'string' ? { resolved: isoOf(resolved) } : {}),
    ...(reporter ? { reporter } : {}),
    fields: fieldsOf(f, extra),
    links: linksOf(f),
    ...versionIdsOf(f),
    comments: (await commentsOf(ctx, h, i)).map((c) => {
      const author = atlassianPerson(c.author);
      return { id: c.id, ...(author ? { author } : {}), at: isoOf(c.created), text: adfText(c.body) };
    }).filter((c) => c.text.trim()),
    attachments: ((f['attachment'] as { id: string; filename: string; content: string; size?: number; mimeType?: string }[] | undefined) ?? []).map((a) => ({ id: a.id, name: a.filename, url: a.content, ...(a.size !== undefined ? { size: a.size } : {}), ...(a.mimeType ? { contentType: mediaType(a.mimeType) } : {}) })),
    ...(history ? { history: [...history] } : {}),
  };
}

/**
 * The fields the source names beyond the usual ones, resolved to ids from
 * the site's field list in one read; none, and no read, when it names none.
 */
export async function jiraExtraFields(given: Ctx): Promise<ExtraFields> {
  const wanted = given.config.fields;
  const names = wanted === 'custom' ? wanted : (wanted ?? []).filter((n) => !(n in JIRA_FIELDS));
  if (names !== 'custom' && !names.length) return NO_EXTRA;
  const ctx = jiraSite(given);
  const extra = resolveFields(await siteFields(ctx, ctx.config.url, await jiraHeaders(ctx, ctx.config)), names);
  ctx.log.info('jira fields resolved', { project: ctx.config.project, read: extra.read.length, missing: extra.missing.length });
  for (const m of extra.missing) ctx.log.warn('jira field not read', { field: m });
  return extra;
}

/** Every field a read asks Jira for: the usual ones and the extra ones. */
const fieldsFor = (extra: ExtraFields): string[] => [...FIELDS, ...extra.read.map((x) => x.id)];

/**
 * The project's tickets as Jira holds them, each from its own side: every
 * one, or with `sinceMinutes` only those Jira changed in that many minutes
 * (JQL's relative time, so the site's zone never matters), as a mirror
 * reads after its first run (VAN-3076). `extra` is what the run resolved
 * of the fields the source names; without it the read resolves them itself.
 */
export async function readJiraTickets(given: Ctx, opts: { readonly sinceMinutes?: number; readonly extra?: ExtraFields } = {}): Promise<Ticket[]> {
  const ctx = jiraSite(given);
  const h = await jiraHeaders(ctx, ctx.config);
  const extra = opts.extra ?? (await jiraExtraFields(ctx));
  const since = opts.sinceMinutes !== undefined ? ` AND updated >= -${Math.max(1, Math.ceil(opts.sinceMinutes))}m` : '';
  const read: Ticket[] = [];
  for await (const page of searchJql(ctx, ctx.config.url, h, { jql: `project = "${ctx.config.project}"${since} ORDER BY key ASC`, fields: fieldsFor(extra), pageSize: ctx.config.pageSize })) {
    read.push(...(await ticketsOf(ctx, h, page, extra)));
  }
  ctx.log.info('jira project read', { project: ctx.config.project, issues: read.length, ...(opts.sinceMinutes !== undefined ? { sinceMinutes: opts.sinceMinutes } : {}) });
  // A full read that finds nothing may be an archived project, which answers no search: read it key by key.
  if (!read.length && opts.sinceMinutes === undefined) return [...(await walkJiraKeys(ctx, h, { extra })).tickets];
  return read;
}

/** Tickets one page of a fill reads: the most Jira's search answers a page. */
export const FILL_PAGE = 100;

/**
 * The project's tickets with only the named fields, a page at a time, by
 * key from the one after `after`: a search that asks Jira for those fields
 * alone, with no comments, attachments, or change log, so a label new to a
 * mirror reaches every item it holds without reading every ticket whole.
 * Custom fields among the names are read by the ids `extra` resolved; a
 * name it could not resolve reads nothing. Each page holds only the
 * fields named.
 */
export async function* readJiraFields(given: Ctx, names: readonly string[], extra: ExtraFields, after?: string): AsyncIterable<FilledTicket[]> {
  const ctx = jiraSite(given);
  const wanted = new Set(names);
  const ids = [...names.flatMap((n) => (n in FIELD_IDS ? [FIELD_IDS[n as keyof typeof FIELD_IDS]] : [])), ...extra.read.filter((x) => wanted.has(x.as)).map((x) => x.id)];
  if (!ids.length) return;
  const h = await jiraHeaders(ctx, ctx.config);
  const from = after ? ` AND key > "${after}"` : '';
  for await (const page of searchJql(ctx, ctx.config.url, h, { jql: `project = "${ctx.config.project}"${from} ORDER BY key ASC`, fields: ids, pageSize: FILL_PAGE })) {
    yield page.map((i) => ({ key: i.key, fields: Object.fromEntries(Object.entries(fieldsOf(i.fields, extra)).filter(([n]) => wanted.has(n))) }));
  }
}

/*
 * Reading by key (VAN-3078). Jira's search answers nothing for an archived
 * project, though each of its issues still reads by its key, so a full read
 * that finds none walks the project's keys: PROJ-1, PROJ-2, and on, a few at
 * a time. A key that answers nothing was deleted (or is past the end); a key
 * Jira answers under another key moved to another project and is that
 * project's to copy. The walk stops after a long run of keys that answer
 * nothing past the last one found. It only reads: the project is never
 * restored, and the tracker is never changed.
 */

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
async function issueByKey(ctx: Ctx, h: Record<string, string>, key: string, extra: ExtraFields): Promise<JiraIssue | undefined> {
  try {
    return await fetchJson<JiraIssue>(ctx, `${ctx.config.url.replace(/\/$/, '')}/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fieldsFor(extra).join(',')}`, { headers: h, expected: [404] });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return undefined;
    throw err;
  }
}

/** Keys one bulk read takes, as Jira allows. */
const BULK = 100;

/**
 * These tickets of the project, whatever changed: a hundred keys to a bulk
 * read, and a key it does not answer read on its own, so an archived issue
 * the bulk read may not see is still found. `gone` holds each key Jira no
 * longer answers in this project (deleted, or moved away).
 */
export async function readJiraTicketsByKey(given: Ctx, keys: readonly string[], known?: ExtraFields): Promise<{ readonly tickets: readonly Ticket[]; readonly gone: readonly string[] }> {
  if (!keys.length) return { tickets: [], gone: [] };
  const ctx = jiraSite(given);
  const h = await jiraHeaders(ctx, ctx.config);
  const extra = known ?? (await jiraExtraFields(ctx));
  const tickets: Ticket[] = [];
  const gone: string[] = [];
  for (let at = 0; at < keys.length; at += BULK) {
    const chunk = keys.slice(at, at + BULK);
    const bulk = await fetchJson<{ issues?: JiraIssue[] }>(ctx, `${ctx.config.url.replace(/\/$/, '')}/rest/api/3/issue/bulkfetch`, { method: 'POST', headers: h, body: JSON.stringify({ issueIdsOrKeys: chunk, fields: fieldsFor(extra) }) });
    const answered = new Map((bulk.issues ?? []).map((i) => [i.key, i]));
    const found: JiraIssue[] = [];
    for (const key of chunk) {
      const issue = answered.get(key) ?? (await issueByKey(ctx, h, key, extra));
      if (issue?.key === key) found.push(issue);
      else gone.push(key);
    }
    tickets.push(...(await ticketsOf(ctx, h, found, extra)));
  }
  ctx.log.info('jira tickets read by key', { project: ctx.config.project, keys: keys.length, tickets: tickets.length, gone: gone.length });
  return { tickets, gone };
}

/** Walks the project's keys from 1 until `gap` keys in a row past the last one found answer nothing. */
export async function walkJiraKeys(given: Ctx, h: Record<string, string>, opts: { readonly gap?: number; readonly extra?: ExtraFields } = {}): Promise<KeyWalk> {
  const ctx = jiraSite(given);
  const gap = opts.gap ?? KEY_GAP;
  const extra = opts.extra ?? NO_EXTRA;
  const project = ctx.config.project;
  const found: Ticket[] = [];
  let last = 0;
  let moved = 0;
  let next = 1;
  while (next - 1 - last < gap) {
    const keys = Array.from({ length: LANES }, (_, i) => next + i);
    const issues = await Promise.all(keys.map((n) => issueByKey(ctx, h, `${project}-${n}`, extra)));
    const here: JiraIssue[] = [];
    for (const [i, issue] of issues.entries()) {
      if (!issue) continue;
      const n = keys[i]!;
      last = Math.max(last, n);
      if (issue.key !== `${project}-${n}`) moved++;
      else here.push(issue);
    }
    found.push(...(await ticketsOf(ctx, h, here, extra)));
    next += LANES;
  }
  const missing = last - found.length - moved;
  ctx.log.info('jira project read by key', { project, issues: found.length, last, missing, moved, stoppedAt: next - 1 });
  return { tickets: found, last, missing, moved, stoppedAt: next - 1 };
}

export const jiraReader: TrackerReader<JiraSource> = {
  id: 'jira',
  sourceSchema: JiraSourceSchema,
  fields: { state: 'Status', type: 'Issue Type', owner: 'Assignee' },
  describe: (s) => `Jira ${s.url.replace(/\/$/, '')} project ${s.project}`,
  withFields: (s, fields) => ({ ...s, fields: fields === 'custom' ? fields : [...fields] }),
  async *read(ctx) {
    yield* withInverses(await readJiraTickets(ctx));
  },
  async download(given, a) {
    const ctx = jiraSite(given);
    const res = await ctx.fetch(a.url, { headers: await jiraHeaders(ctx, ctx.config), signal: ctx.signal });
    if (!res.ok) throw new HttpError(res.status, a.url, await res.text());
    return res.body ?? new Blob([]).stream();
  },
};
