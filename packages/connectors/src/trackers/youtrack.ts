/**
 * Reads a YouTrack project (REST, `<url>/api/`): its issues page by page
 * from the project's admin list, which archived projects answer too, then
 * each issue's links, comments, attachments, and history, whose project
 * moves carry the keys it had before. Times come in Unix milliseconds and
 * periods in minutes. Accounts YouTrack uses for its own changes are marked
 * as the system. A mail's HTML is written as Markdown, with each picture
 * named by the file that holds it (`mail-text.ts`). A mirror reads the
 * issues that changed the same way, each by its id.
 */
import { createHash } from 'node:crypto';
import { mediaType } from '../media-type.ts';
import { isMail, mailText, type MailPicture } from './mail-text.ts';
import { isoOf, linkTypeOf, withInverses, type Ticket, type TicketAttachment, type TicketLink, type TicketPerson, type TicketValue, type TrackerReader } from './ticket.ts';
import { all, askOne, download, pages, projectOf, site, USER, YoutrackSourceSchema, ytPerson, type YoutrackSource, type YtCtx, type YtProject, type YtUser } from './youtrack-client.ts';
import { activitiesOf, formerKeysOf, historyOf } from './youtrack-history.ts';

export { YoutrackSourceSchema, ytPerson, type YoutrackSource } from './youtrack-client.ts';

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
  project?: { id?: string } | null;
  tags?: { name?: string }[];
  channel?: { $type?: string } | null;
  visibility?: { permittedUsers?: YtUser[] } | null;
  watchers?: { issueWatchers?: { user?: YtUser | null }[] } | null;
}

const ISSUE_FIELDS = `id,idReadable,summary,description,created,updated,resolved,reporter(${USER}),project(id),tags(name),channel($type),visibility(permittedUsers(${USER})),watchers(issueWatchers(user(${USER}))),customFields(name,$type,value(${USER},minutes,presentation,text))`;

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

/** Who a comment is for: anyone who sees the issue, its reporter too, or only the groups and people it names. Undefined when YouTrack says neither. */
function audienceOf(v: { $type?: string } | null | undefined): 'team' | 'public' | undefined {
  if (v?.$type === 'UnlimitedVisibility') return 'public';
  return v?.$type === 'LimitedVisibility' ? 'team' : undefined;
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

/** Where an attachment downloads from: its url under the instance, signed with the same token. */
export function attachmentUrl(base: string, url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const u = new URL(base);
  const path = u.pathname.replace(/\/$/, '');
  return path && url.startsWith(`${path}/`) ? `${u.origin}${url}` : `${base.replace(/\/$/, '')}${url}`;
}

interface YtFile {
  id: string;
  name: string;
  url: string;
  size?: number;
  mimeType?: string;
}

interface YtComment {
  id: string;
  text?: string | null;
  created: number;
  updated?: number | null;
  author?: YtUser;
  deleted?: boolean;
  visibility?: { $type?: string } | null;
  attachments?: { id?: string; name?: string }[];
}

const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** A file's name as a picture's address in Markdown, which takes no space and no loose bracket. */
const asAddress = (name: string): string => encodeURIComponent(name).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);

/** A picture written into a mail's own HTML, as a file: YouTrack keeps none for it. */
const DATA = /^data:([\w.+-]+\/[\w.+-]+)?(?:;[\w-]+=[^;,]*)*;base64,([\s\S]*)$/i;

/** The files of an issue as its texts name them, and the ones found inside the texts. */
class Files {
  readonly inline = new Map<string, TicketAttachment>();
  constructor(private readonly files: readonly YtFile[]) {}

  /** Which file a picture's address is; undefined for one on the web. */
  readonly find = (src: string): MailPicture | undefined => {
    const id = /\/files\/(\d+-\d+)/.exec(src)?.[1];
    const cid = /^cid:([^@]*)/i.exec(src)?.[1];
    const name = decoded(cid ?? src);
    const held = this.files.find((f) => f.id === id) ?? this.files.find((f) => f.name === name);
    if (held) return { file: held.name };
    const data = DATA.exec(src);
    if (data) {
      const bytes = Buffer.from(data[2]!, 'base64');
      const at = `inline-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`;
      const type = mediaType(data[1] ?? 'application/octet-stream');
      const file = { id: at, name: `${at}.${type.split('/')[1]!.replace(/\W.*$/, '')}`, url: src, size: bytes.length, contentType: type };
      this.inline.set(at, file);
      return { file: file.name };
    }
    return /^https?:/i.test(src) ? undefined : { gone: 'a picture YouTrack did not keep' };
  };

  /** A text as Markdown, then each file sent with it that it does not draw. */
  text(said: string | null | undefined, sent: readonly { id?: string; name?: string }[] = []): string {
    const drawn = new Set<string>();
    const text = isMail(said ?? '')
      ? mailText(said!, (src) => {
          const at = this.find(src);
          if (at && 'file' in at) drawn.add(at.file);
          return at;
        })
      : // YouTrack gives a picture's size in braces after it.
        (said ?? '').replace(/(!\[[^\]\n]*\])\(((?:[^()\n]|\([^()\n]*\))*)\)(?:\{[^}\n]*\})?/g, (_, words: string, src: string) => {
          const name = decoded(src.trim());
          drawn.add(name);
          return `${words}(${this.files.some((f) => f.name === name) ? asAddress(name) : src})`;
        });
    const rest = sent.flatMap((f) => (f.name && !drawn.has(f.name) ? [`![${f.name.replace(/[[\]]/g, '')}](${asAddress(f.name)})`] : []));
    return [text, ...(rest.length ? [rest.join('\n')] : [])].filter((x) => x.trim()).join('\n\n');
  }
}

/** How a ticket of a help desk came in; undefined when someone on the team made it. */
const CHANNELS: Readonly<Record<string, string>> = { MailboxChannel: 'Email', FeedbackForm: 'Form' };

/** Who follows an issue beside whoever wrote it: on a help desk the people copied on its mail, elsewhere its watchers. */
function followersOf(i: YtIssue, project: YtProject): TicketPerson[] {
  const users = project.desk ? (i.visibility?.permittedUsers ?? []) : (i.watchers?.issueWatchers ?? []).map((w) => w.user);
  const people = users.flatMap((u) => ytPerson(u) ?? []).filter((p) => !p.system && p.login !== i.reporter?.login && (!project.mailbox || p.email?.toLowerCase() !== project.mailbox.toLowerCase()));
  return [...new Map(people.map((p) => [p.login ?? p.email, p])).values()];
}

async function ticketOf(ctx: YtCtx, project: YtProject, i: YtIssue): Promise<Ticket> {
  const base = `/issues/${encodeURIComponent(i.id)}`;
  const [links, comments, attachments, activities] = await Promise.all([
    all<YtLink>(ctx, `${base}/links?fields=direction,linkType(name,sourceToTarget,targetToSource),issues(idReadable)`),
    all<YtComment>(ctx, `${base}/comments?fields=id,text,created,updated,deleted,visibility($type),attachments(id,name),author(${USER})`),
    all<YtFile>(ctx, `${base}/attachments?fields=id,name,url,size,mimeType`),
    activitiesOf(ctx, i.id),
  ]);
  const fields: Record<string, TicketValue> = {};
  for (const f of i.customFields ?? []) {
    const v = ytValue(f);
    if (v) fields[f.name] = v;
  }
  const tags = (i.tags ?? []).flatMap((t) => t.name ?? []);
  if (tags.length) fields['Tags'] ??= { type: 'choice', values: tags };
  const channel = CHANNELS[i.channel?.$type ?? ''];
  if (channel) fields['Channel'] ??= { type: 'choice', values: [channel] };
  const files = new Files(attachments);
  const body = files.text(i.description);
  const said = comments.filter((c) => !c.deleted).flatMap((c): Ticket['comments'] => {
    const text = files.text(c.text, c.attachments);
    if (!text.trim()) return [];
    const author = ytPerson(c.author);
    const audience = audienceOf(c.visibility);
    return [{ id: c.id, ...(author ? { author } : {}), at: isoOf(c.created), ...(c.updated && c.updated > c.created ? { edited: isoOf(c.updated) } : {}), text, ...(audience ? { audience } : {}) }];
  });
  const former = formerKeysOf(activities, i.idReadable);
  const history = historyOf(activities);
  const reporter = ytPerson(i.reporter);
  const followers = followersOf(i, project);
  return {
    key: i.idReadable,
    url: `${site(ctx)}/issue/${i.idReadable}`,
    title: i.summary ?? i.idReadable,
    body,
    created: isoOf(i.created),
    ...(i.updated ? { updated: isoOf(i.updated) } : {}),
    ...(i.resolved ? { resolved: isoOf(i.resolved) } : {}),
    ...(reporter ? { reporter } : {}),
    ...(followers.length ? { followers } : {}),
    fields,
    links: linksOf(links),
    comments: said,
    attachments: [...attachments.map((a) => ({ id: a.id, name: a.name, url: attachmentUrl(ctx.config.url, a.url), ...(a.size !== undefined ? { size: a.size } : {}), ...(a.mimeType ? { contentType: mediaType(a.mimeType) } : {}) })), ...files.inline.values()],
    ...(former.length ? { formerKeys: former } : {}),
    ...(history.length ? { history } : {}),
    ...(project.desk ? { desk: {} } : {}),
  };
}

/** How many issues are read side by side. */
const AT_ONCE = 4;

/** The tickets of these issues, in their order, a few read at a time. */
async function ticketsOf(ctx: YtCtx, project: YtProject, issues: readonly YtIssue[]): Promise<Ticket[]> {
  const out: Ticket[] = [];
  for (let at = 0; at < issues.length; at += AT_ONCE) out.push(...(await Promise.all(issues.slice(at, at + AT_ONCE).map((i) => ticketOf(ctx, project, i)))));
  return out;
}

/** Every ticket of the project. */
export async function readYoutrackTickets(ctx: YtCtx, project: YtProject): Promise<Ticket[]> {
  const read: YtIssue[] = [];
  for await (const i of pages<YtIssue>(ctx, `/admin/projects/${encodeURIComponent(project.id)}/issues?fields=${ISSUE_FIELDS}`)) read.push(i);
  return withInverses(await ticketsOf(ctx, project, read));
}

/** These tickets, each by its id or its key, and the ones the project holds no more: deleted, or moved to another. */
export async function readYoutrackTicketsById(ctx: YtCtx, project: YtProject, ids: readonly string[]): Promise<{ readonly tickets: Ticket[]; readonly gone: string[] }> {
  const read: YtIssue[] = [];
  const gone: string[] = [];
  for (const id of ids) {
    const i = await askOne<YtIssue>(ctx, `/issues/${encodeURIComponent(id)}?fields=${ISSUE_FIELDS}`);
    if (!i || (i.project?.id !== undefined && i.project.id !== project.id)) gone.push(id);
    else read.push(i);
  }
  return { tickets: await ticketsOf(ctx, project, read), gone };
}

export const youtrackReader: TrackerReader<YoutrackSource> = {
  id: 'youtrack',
  sourceSchema: YoutrackSourceSchema,
  fields: { state: 'State', type: 'Type', owner: 'Assignee' },
  describe: (s) => `YouTrack ${s.url.replace(/\/$/, '')} project ${s.project}`,
  async *read(ctx) {
    const read = await readYoutrackTickets(ctx, await projectOf(ctx));
    ctx.log.info('youtrack project read', { project: ctx.config.project, issues: read.length });
    yield* read;
  },
  async download(ctx, a: TicketAttachment) {
    const data = DATA.exec(a.url);
    return data ? new Blob([Buffer.from(data[2]!, 'base64')]).stream() : download(ctx, a.url);
  },
};
