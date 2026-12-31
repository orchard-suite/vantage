/**
 * Reads a YouTrack project (REST, `<url>/api/`) for an import: its issues
 * page by page from the project's admin list, which archived projects
 * answer too, then each issue's links, comments, attachments, and the
 * project moves in its history, which carry the keys it had before. Times
 * come in Unix milliseconds and periods in minutes. Accounts YouTrack uses
 * for its own changes are marked as the system.
 */
import { z } from 'zod';
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { mediaType } from '../media-type.ts';
import { isoOf, linkTypeOf, withInverses, type Ticket, type TicketAttachment, type TicketLink, type TicketPerson, type TicketValue, type TrackerReader } from './ticket.ts';

export const YoutrackSourceSchema = z
  .object({
    url: z.string().url().describe('The instance, for example https://tracker.example.com'),
    project: z.string().min(1).describe("The project's short name (SHOP) or its database id (0-12)"),
    token: z.string().min(1).describe('Secret reference for a permanent token; on a laptop, the path of the file that holds it'),
    pageSize: z.number().int().min(1).max(500).default(100),
  })
  .strict();

export type YoutrackSource = z.output<typeof YoutrackSourceSchema>;

interface YtUser {
  login?: string;
  email?: string;
  fullName?: string;
  name?: string;
}

interface YtValue extends YtUser {
  minutes?: number;
  presentation?: string;
  text?: string;
}

interface YtField {
  name: string;
  $type: string;
  value: YtValue | YtValue[] | number | string | null;
}

interface YtIssue {
  id: string;
  idReadable: string;
  summary?: string;
  description?: string | null;
  created: number;
  updated?: number;
  resolved?: number | null;
  reporter?: YtUser | null;
  customFields?: YtField[];
}

const USER = 'login,email,fullName,name';
const ISSUE_FIELDS = `id,idReadable,summary,description,created,updated,resolved,reporter(${USER}),customFields(name,$type,value(${USER},minutes,presentation,text))`;

/** Accounts YouTrack makes its own changes as; history by them is the system's. */
const SYSTEM = /^(login_change_handler_|custom_fields_user_|system_user@)/;

export function ytPerson(u: YtUser | null | undefined): TicketPerson | undefined {
  if (!u) return undefined;
  const login = u.login ?? undefined;
  if (login !== undefined && SYSTEM.test(login)) return { login, name: 'system', system: true };
  return { ...(login !== undefined ? { login } : {}), ...(u.email ? { email: u.email } : {}), ...((u.fullName ?? u.name) ? { name: (u.fullName ?? u.name)! } : {}) };
}

/** A custom field's value in the ticket's typed shape; undefined when it is empty. */
export function ytValue(f: YtField): TicketValue | undefined {
  const v = f.value;
  if (v === null || v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (!v.length) return undefined;
    if (v.some((x) => x.login !== undefined)) return { type: 'people', people: v.map((x) => ytPerson(x)!).filter(Boolean) };
    return { type: 'choice', values: v.map((x) => x.name ?? x.presentation ?? '').filter(Boolean) };
  }
  if (typeof v === 'number') return /Date/.test(f.$type) ? { type: 'date', date: isoOf(v).slice(0, 10) } : { type: 'number', value: v };
  if (typeof v === 'string') return { type: 'text', value: v };
  if (v.minutes !== undefined) return { type: 'period', minutes: v.minutes };
  if (v.login !== undefined) return { type: 'people', people: [ytPerson(v)!] };
  if (v.name !== undefined) return { type: 'choice', values: [v.name] };
  const text = v.text ?? v.presentation;
  return text !== undefined ? { type: 'text', value: text } : undefined;
}

type Ctx = ConnectorContext<YoutrackSource>;

async function headers(ctx: Ctx): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await ctx.secrets(ctx.config.token)}`, accept: 'application/json' };
}

const api = (ctx: Ctx): string => `${ctx.config.url.replace(/\/$/, '')}/api`;

/** Every row of a list, asked for a page at a time with $top and $skip. */
async function* pages<T>(ctx: Ctx, h: Record<string, string>, path: string): AsyncIterable<T> {
  const size = ctx.config.pageSize;
  for (let skip = 0; ; skip += size) {
    const rows = await fetchJson<T[]>(ctx, `${api(ctx)}${path}${path.includes('?') ? '&' : '?'}$top=${size}&$skip=${skip}`, { headers: h });
    yield* rows;
    if (rows.length < size) return;
  }
}

async function all<T>(ctx: Ctx, h: Record<string, string>, path: string): Promise<T[]> {
  const out: T[] = [];
  for await (const r of pages<T>(ctx, h, path)) out.push(r);
  return out;
}

/** Who a comment is for: anyone who sees the issue, its reporter too, or only the groups and people it names. Undefined when YouTrack says neither. */
function audienceOf(v: { $type?: string } | null | undefined): 'team' | 'public' | undefined {
  if (v?.$type === 'UnlimitedVisibility') return 'public';
  return v?.$type === 'LimitedVisibility' ? 'team' : undefined;
}

/** The project's database id, from its short name when that is what the source gives. */
async function projectId(ctx: Ctx, h: Record<string, string>): Promise<string> {
  const p = ctx.config.project;
  if (/^\d+-\d+$/.test(p)) return p;
  const found = (await all<{ id: string; shortName: string }>(ctx, h, '/admin/projects?fields=id,shortName')).find((x) => x.shortName.toLowerCase() === p.toLowerCase());
  if (!found) throw new Error(`YouTrack has no project ${p} that this token can read`);
  return found.id;
}

interface YtLink {
  direction: 'OUTWARD' | 'INWARD' | 'BOTH';
  linkType: { name: string; sourceToTarget?: string; targetToSource?: string };
  issues: { idReadable: string }[];
}

/** A link's type from this issue's side: an outward link reads source to target, an inward one target to source. */
function linksOf(rows: readonly YtLink[]): TicketLink[] {
  const out: TicketLink[] = [];
  for (const l of rows) {
    const words = l.direction === 'INWARD' ? l.linkType.targetToSource : l.linkType.sourceToTarget;
    const type = linkTypeOf(words ?? '') ?? (/relate/i.test(l.linkType.name) ? 'relates' : undefined);
    if (!type) continue;
    for (const i of l.issues) out.push({ type, key: i.idReadable });
  }
  return out;
}

/** The key a project move took away: YouTrack sends the number and the project, never the readable key. */
interface YtIssueKey {
  numberInProject?: number;
  project?: { shortName?: string };
}

function keyOf(k: YtIssueKey): string {
  return k.project?.shortName && k.numberInProject !== undefined ? `${k.project.shortName}-${k.numberInProject}` : '';
}

/** Where an attachment downloads from: its url under the instance, signed with the same token. */
export function attachmentUrl(base: string, url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const u = new URL(base);
  const path = u.pathname.replace(/\/$/, '');
  return path && url.startsWith(`${path}/`) ? `${u.origin}${url}` : `${base.replace(/\/$/, '')}${url}`;
}

async function ticketOf(ctx: Ctx, h: Record<string, string>, i: YtIssue): Promise<Ticket> {
  const base = `/issues/${encodeURIComponent(i.id)}`;
  const [links, comments, attachments, moves] = await Promise.all([
    all<YtLink>(ctx, h, `${base}/links?fields=direction,linkType(name,sourceToTarget,targetToSource),issues(idReadable)`),
    all<{ id: string; text?: string; created: number; author?: YtUser; deleted?: boolean; visibility?: { $type?: string } | null }>(ctx, h, `${base}/comments?fields=id,text,created,deleted,visibility($type),author(${USER})`),
    all<{ id: string; name: string; url: string; size?: number; mimeType?: string }>(ctx, h, `${base}/attachments?fields=id,name,url,size,mimeType`),
    all<{ removed?: YtIssueKey[] | YtIssueKey }>(ctx, h, `${base}/activities?categories=ProjectCategory&fields=removed(numberInProject,project(shortName))`),
  ]);
  const fields: Record<string, TicketValue> = {};
  for (const f of i.customFields ?? []) {
    const v = ytValue(f);
    if (v) fields[f.name] = v;
  }
  const former = [...new Set(moves.flatMap((m) => (Array.isArray(m.removed) ? m.removed : m.removed ? [m.removed] : []).map(keyOf)).filter((k) => k && k !== i.idReadable))];
  const reporter = ytPerson(i.reporter);
  return {
    key: i.idReadable,
    url: `${ctx.config.url.replace(/\/$/, '')}/issue/${i.idReadable}`,
    title: i.summary ?? i.idReadable,
    body: i.description ?? '',
    created: isoOf(i.created),
    ...(i.updated ? { updated: isoOf(i.updated) } : {}),
    ...(i.resolved ? { resolved: isoOf(i.resolved) } : {}),
    ...(reporter ? { reporter } : {}),
    fields,
    links: linksOf(links),
    comments: comments.filter((c) => !c.deleted && c.text?.trim()).map((c) => {
      const author = ytPerson(c.author);
      const audience = audienceOf(c.visibility);
      return { id: c.id, ...(author ? { author } : {}), at: isoOf(c.created), text: c.text!, ...(audience ? { audience } : {}) };
    }),
    attachments: attachments.map((a) => ({ id: a.id, name: a.name, url: attachmentUrl(ctx.config.url, a.url), ...(a.size !== undefined ? { size: a.size } : {}), ...(a.mimeType ? { contentType: mediaType(a.mimeType) } : {}) })),
    ...(former.length ? { formerKeys: former } : {}),
  };
}

export const youtrackReader: TrackerReader<YoutrackSource> = {
  id: 'youtrack',
  sourceSchema: YoutrackSourceSchema,
  fields: { state: 'State', type: 'Type', owner: 'Assignee' },
  describe: (s) => `YouTrack ${s.url.replace(/\/$/, '')} project ${s.project}`,
  async *read(ctx) {
    const h = await headers(ctx);
    const id = await projectId(ctx, h);
    const read: Ticket[] = [];
    for await (const i of pages<YtIssue>(ctx, h, `/admin/projects/${encodeURIComponent(id)}/issues?fields=${ISSUE_FIELDS}`)) read.push(await ticketOf(ctx, h, i));
    ctx.log.info('youtrack project read', { project: ctx.config.project, issues: read.length });
    yield* withInverses(read);
  },
  async download(ctx, a: TicketAttachment) {
    const res = await ctx.fetch(a.url, { headers: await headers(ctx), signal: ctx.signal });
    if (!res.ok) throw new HttpError(res.status, a.url, await res.text());
    return res.body ?? new Blob([]).stream();
  },
};
