/**
 * Mirrors one Confluence space into a space of its own (VAN-3202). Every
 * run lists every current page of the space without its text, with each
 * page's parent, place, title, and version: that list is the tree the hub
 * keeps, so it sees moves, renames, order, and deletes. A page whose
 * version moved since the run that last sent it is read again with its
 * text, its files, and whether Confluence restricts who views it; at most
 * PAGES_PER_RUN a run, so a large space comes across over a few runs and
 * no run outlasts its limit. Each file's bytes go to the hub's file drop
 * once. A page Confluence restricts from viewing, itself or by a page or
 * folder above it, is sent only as a restricted node, with no title or
 * text. A restriction is read when its page is read, and every page's
 * once a day, so one set without an edit reaches the mirror within a day;
 * a restriction that cannot be read counts as restricted. When the hub
 * asks (`readAll`), the runs read every page again until one reads the
 * last page and says so (`full`): a page the hub could not save does not
 * hold the pass, for the hub names it (`again`) and every run reads it
 * first until it saves. Each page read names who made it and who wrote its
 * version, as Atlassian accounts with the names Confluence's bulk lookup
 * gives, the shape the Jira mirror sends. The connector never writes to
 * Confluence.
 */
import { z } from 'zod';
import type { Batch } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { mediaType } from '../../media-type.ts';
import type { TicketPerson } from '../../trackers/ticket.ts';
import { atlassianPerson } from '../../trackers/jira.ts';
import type { WikiNode, WikiPage } from '../../wiki/page.ts';
import { readAdf } from './adf.ts';
import { BODIES_AT_ONCE, confluence, each, type Confluence, type ConfluenceFolder, type ConfluencePage } from './client.ts';

export const ConfluenceMirrorConfigSchema = z
  .object({
    url: z.string().url().describe('Site base URL, for example https://example.atlassian.net'),
    space: z.string().min(1).max(255).describe('The space key, for example SHOP'),
    email: z.string().min(1).describe('Account the API token belongs to'),
    token: z.string().min(1).describe('Secret reference for the API token'),
    readAll: z.boolean().optional().describe('Set by the hub: read every page again, over as many runs as it takes (VAN-3078)'),
    again: z.array(z.string()).max(500).optional().describe('Set by the hub: pages it could not save, read again first on every run until it saves them'),
  })
  .strict();
export type ConfluenceMirrorConfig = z.output<typeof ConfluenceMirrorConfigSchema>;

/** The most pages one run reads with their text. */
export const PAGES_PER_RUN = 400;
/** Calls a run makes at once to one site. */
const AT_ONCE = 8;
/** How often every page's restriction is read again, changed or not. */
export const SWEEP_HOURS = 24;

const VERSIONS = 'confluence-mirror:versions';
const FILES = 'confluence-mirror:files';
const OWED = 'confluence-mirror:owed';
const RESTRICTED = 'confluence-mirror:restricted';
const SWEPT = 'confluence-mirror:swept';
const PASS = 'confluence-mirror:pass';

const Versions = z.record(z.string(), z.number().int());
const Files = z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/));
const Ids = z.array(z.string());

const readKept = <T>(ctx: ConnectorContext, key: string, schema: z.ZodType<T>, empty: T): T => {
  const r = schema.safeParse(ctx.kept?.get(key));
  return r.success ? r.data : empty;
};

/** The page of the space a link opens: by its path or its pageId, on the site or relative to it. */
export function pageOfUrl(site: string, url: string, known: ReadonlyMap<string, string>): string | undefined {
  if (/^https?:\/\//.test(url) && !url.startsWith(site)) return undefined;
  const id = /\/pages\/(\d+)(?:[/?#]|$)/.exec(url)?.[1] ?? /[?&]pageId=(\d+)/.exec(url)?.[1];
  return id && known.has(id) ? id : undefined;
}

interface Tree {
  readonly nodes: WikiNode[];
  readonly pages: readonly ConfluencePage[];
  readonly restricted: ReadonlySet<string>;
}

/** The folders the pages sit in, read up to the top, each once. */
async function foldersOf(c: Confluence, pages: readonly ConfluencePage[]): Promise<Map<string, ConfluenceFolder>> {
  const found = new Map<string, ConfluenceFolder>();
  let want = [...new Set(pages.filter((p) => p.parentType === 'folder' && p.parentId).map((p) => p.parentId!))];
  while (want.length) {
    const got = await each(want, AT_ONCE, (id) => c.folder(id));
    for (const f of got) if (f) found.set(f.id, f);
    want = [...new Set(got.filter((f): f is ConfluenceFolder => !!f && f.parentType === 'folder' && !!f.parentId && !found.has(f.parentId)).map((f) => f.parentId!))];
  }
  return found;
}

/** The tree, with every page and folder Confluence restricts, by itself or a node above it, marked. */
async function readTree(ctx: ConnectorContext<ConfluenceMirrorConfig>, c: Confluence, spaceId: string, sweep: boolean, changed: (p: ConfluencePage) => boolean): Promise<Tree> {
  const pages = await c.pages(spaceId);
  const folders = await foldersOf(c, pages);
  const before = new Set(readKept(ctx, RESTRICTED, Ids, []));
  const own = new Set<string>();
  // A restriction that cannot be read counts as one: the mirror never shows what it could not check.
  const check = async (kind: 'pages' | 'folders', id: string): Promise<void> => {
    const r = await c.restricted(kind, id).catch((err: unknown) => {
      if (ctx.signal.aborted) throw err;
      ctx.log.warn('confluence mirror restriction not read', { id, error: (err as Error).message });
      return true;
    });
    if (r) own.add(id);
  };
  const recheck = pages.filter((p) => sweep || changed(p) || before.has(p.id));
  await each(recheck, AT_ONCE, (p) => check('pages', p.id));
  for (const p of pages) if (!sweep && !recheck.includes(p) && before.has(p.id)) own.add(p.id);
  if (sweep) await each([...folders.keys()], AT_ONCE, (id) => check('folders', id));
  else for (const id of folders.keys()) if (before.has(id)) own.add(id);
  ctx.kept?.set(RESTRICTED, [...own]);
  const parentOf = new Map<string, string | undefined>([...pages.map((p) => [p.id, p.parentId ?? undefined] as const), ...[...folders.values()].map((f) => [f.id, f.parentId ?? undefined] as const)]);
  const restricted = new Set<string>();
  const isRestricted = (id: string, seen = new Set<string>()): boolean => {
    if (own.has(id)) return true;
    const up = parentOf.get(id);
    return up !== undefined && parentOf.has(up) && !seen.has(up) ? isRestricted(up, seen.add(id)) : false;
  };
  for (const id of parentOf.keys()) if (isRestricted(id)) restricted.add(id);
  const site = c.site;
  const node = (n: ConfluencePage | ConfluenceFolder, kind: WikiNode['kind']): WikiNode => {
    const parent = n.parentId && parentOf.has(n.parentId) ? n.parentId : undefined;
    const url = `${site}/wiki${n._links?.webui ?? `/pages/viewpage.action?pageId=${n.id}`}`;
    if (restricted.has(n.id)) return { id: n.id, kind, title: '', ...(parent ? { parent } : {}), url: `${site}/wiki/pages/viewpage.action?pageId=${n.id}`, restricted: true };
    const version = 'version' in n ? n.version?.number : undefined;
    const created = 'createdAt' in n ? n.createdAt : undefined;
    return { id: n.id, kind, title: n.title, ...(parent ? { parent } : {}), ...(typeof n.position === 'number' ? { place: n.position } : {}), ...(version ? { version } : {}), ...(created ? { created } : {}), url };
  };
  return { nodes: [...[...folders.values()].map((f) => node(f, 'folder')), ...pages.map((p) => node(p, 'page'))], pages, restricted };
}

/** The person an account id names, as the Jira mirror sends one; undefined for no id. */
type People = (accountId: string | undefined) => TicketPerson | undefined;

/**
 * Looks up every account the pages name that this run has not met, by
 * Confluence's bulk lookup, so each person comes with their name and, where
 * Confluence shows it, their email. An account the lookup does not answer
 * is sent by its id alone, as the hub matches any account.
 */
async function peopleOf(ctx: ConnectorContext<ConfluenceMirrorConfig>, c: Confluence, pages: readonly ConfluencePage[], met: Map<string, TicketPerson>): Promise<People> {
  const ids = [...new Set(pages.flatMap((p) => [p.authorId, p.version?.authorId]).filter((id): id is string => !!id && !met.has(id)))];
  if (ids.length) {
    const found = await c.users(ids).catch((err: unknown) => {
      if (ctx.signal.aborted) throw err;
      ctx.log.warn('confluence mirror people not looked up', { accounts: ids.length, error: (err as Error).message });
      return [];
    });
    for (const u of found) {
      const person = atlassianPerson({ accountId: u.accountId, ...(u.email ? { emailAddress: u.email } : {}), ...((u.displayName ?? u.publicName) ? { displayName: u.displayName ?? u.publicName } : {}), ...(u.accountType ? { accountType: u.accountType } : {}) });
      if (person) met.set(u.accountId, person);
    }
  }
  return (id) => (id ? (met.get(id) ?? { login: id }) : undefined);
}

/** One page with its text read out and each of its files sent, by the hash kept or sent now; a file not sent leaves the page owing. */
async function pageOf(ctx: ConnectorContext<ConfluenceMirrorConfig>, c: Confluence, p: ConfluencePage, known: ReadonlyMap<string, string>, sent: Record<string, string>, who: People): Promise<{ page: WikiPage; owes: boolean }> {
  const attachments = await c.attachments(p.id);
  const byFile = new Map(attachments.filter((a) => a.fileId).map((a) => [a.fileId!, { id: a.id, name: a.title }]));
  let doc: unknown;
  try {
    doc = JSON.parse(p.body?.atlas_doc_format?.value ?? '{}');
  } catch {
    ctx.log.warn('confluence mirror page body not read', { page: p.id });
    doc = {};
  }
  const read = readAdf(doc, { page: (url) => pageOfUrl(c.site, url, known), title: (id) => known.get(id), file: (id) => byFile.get(id) });
  let owes = false;
  const files: WikiPage['attachments'] = [];
  for (const a of attachments) {
    const ref = `${a.id}@${a.version?.number ?? 1}`;
    let sha = sent[ref];
    if (!sha && ctx.files) {
      try {
        sha = await ctx.files.put(await c.download(a), mediaType(a.mediaType));
        sent[ref] = sha;
        ctx.kept?.hold(FILES, sent);
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        if (!(err instanceof HttpError && err.status === 404)) owes = true;
        ctx.log.warn('confluence mirror file not sent', { page: p.id, attachment: a.id, error: (err as Error).message });
      }
    } else if (!sha) owes = true;
    files.push({ id: a.id, name: a.title, url: `${c.site}/wiki${a.downloadLink ?? ''}`, ...(a.fileSize !== undefined ? { size: a.fileSize } : {}), ...(a.mediaType ? { contentType: a.mediaType } : {}), ...(sha ? { sha256: sha } : {}) });
  }
  const author = who(p.authorId);
  const editor = who(p.version?.authorId);
  const page: WikiPage = { id: p.id, title: p.title, url: `${c.site}/wiki${p._links?.webui ?? `/pages/viewpage.action?pageId=${p.id}`}`, version: p.version?.number ?? 1, created: p.createdAt ?? p.version?.createdAt ?? new Date(0).toISOString(), updated: p.version?.createdAt ?? p.createdAt ?? new Date(0).toISOString(), ...(author ? { author } : {}), ...(editor ? { editor } : {}), body: read.body, fields: read.fields, keys: read.keys.slice(0, 500), attachments: files.slice(0, 500) };
  return { page, owes };
}

export const confluenceMirrorConnector: Connector<ConfluenceMirrorConfig> = {
  id: 'confluence-mirror',
  configSchema: ConfluenceMirrorConfigSchema,
  readAll: (config) => ({ ...config, readAll: true }),
  readAgain: (config, pages) => ({ ...config, again: [...pages].slice(0, 500) }),
  async *discover(ctx) {
    const began = ctx.now();
    const c = await confluence(ctx, ctx.config);
    const space = await c.space(ctx.config.space);
    // A pass the hub asked for starts once: its runs read every page again, and the one that finishes it says so.
    const passing = ctx.kept?.get(PASS) === true;
    if (ctx.config.readAll && !passing) ctx.kept?.set(VERSIONS, {});
    const versions = readKept(ctx, VERSIONS, Versions, {});
    // The first read of the space is a pass too: the run that finishes it read every page.
    const pass = passing || !!ctx.config.readAll || Object.keys(versions).length === 0;
    if (pass) ctx.kept?.set(PASS, true);
    const owed = new Set(readKept(ctx, OWED, Ids, []));
    const first = Object.keys(versions).length === 0;
    const swept = ctx.kept?.get(SWEPT);
    const sweep = typeof swept !== 'string' || began.getTime() - Date.parse(swept) >= SWEEP_HOURS * 3_600_000 || first;
    const again = new Set(ctx.config.again ?? []);
    const changed = (p: ConfluencePage): boolean => versions[p.id] !== p.version?.number || owed.has(p.id) || again.has(p.id);
    const tree = await readTree(ctx, c, space.id, sweep, changed);
    if (sweep) ctx.kept?.set(SWEPT, began.toISOString());
    // A restricted page is never named by its title: a link to it keeps its Confluence address.
    const known = new Map(tree.pages.filter((p) => !tree.restricted.has(p.id)).map((p) => [p.id, p.title]));
    // What is owed goes first, so a run full of a pass still reads it.
    const due = tree.pages.filter((p) => !tree.restricted.has(p.id) && changed(p)).sort((a, b) => Number(owed.has(b.id) || again.has(b.id)) - Number(owed.has(a.id) || again.has(a.id)));
    const now = due.slice(0, PAGES_PER_RUN);
    const sent = readKept(ctx, FILES, Files, {});
    const read: WikiPage[] = [];
    const owes = new Set<string>();
    const met = new Map<string, TicketPerson>();
    const listed = new Map(now.map((p) => [p.id, p.version?.number ?? 1]));
    for (let i = 0; i < now.length; i += BODIES_AT_ONCE) {
      const ask = now.slice(i, i + BODIES_AT_ONCE).map((p) => p.id);
      // Only the pages asked for are kept: a page the run did not clear is never carried, whatever an answer holds.
      const bodies = (await c.bodies(ask)).filter((p) => ask.includes(p.id));
      const who = await peopleOf(ctx, c, bodies, met);
      const got = await each(bodies, AT_ONCE, (p) => pageOf(ctx, c, p, known, sent, who));
      for (const g of got) {
        read.push(g.page);
        // Kept by the version the list named, so an edit made while the run read is read again next time.
        versions[g.page.id] = listed.get(g.page.id) ?? g.page.version;
        if (g.owes) owes.add(g.page.id);
      }
    }
    ctx.kept?.set(FILES, sent);
    // A page gone from the space, or restricted now, owes nothing more; one read again is kept by the version it was read at.
    for (const id of Object.keys(versions)) if (!known.has(id) || tree.restricted.has(id)) delete versions[id];
    ctx.kept?.set(VERSIONS, versions);
    const stillOwed = [...owed].filter((id) => known.has(id) && !tree.restricted.has(id) && !read.some((p) => p.id === id)).concat([...owes]);
    ctx.kept?.set(OWED, [...new Set(stillOwed)]);
    const left = due.length - now.length;
    const done = left === 0;
    if (done) ctx.kept?.set(PASS, false);
    ctx.log.info('confluence mirror read', { space: space.key, pages: tree.pages.length, read: read.length, left, restricted: tree.restricted.size, owed: stillOwed.length, swept: sweep });
    const batch: Batch = {
      source: 'confluence-mirror',
      observed: began.toISOString(),
      partial: true,
      entities: [],
      relations: [],
      wiki: { system: 'confluence', site: c.site, space: { key: space.key, name: space.name, ...(space.homepageId ? { home: space.homepageId } : {}) }, tree: tree.nodes, pages: read },
      ...(done && stillOwed.length === 0 ? { complete: true } : {}),
      ...(done && pass ? { full: true } : {}),
      ...(left ? { warnings: [`${left} pages wait for the next run: a run reads at most ${PAGES_PER_RUN}`] } : {}),
    };
    yield batch;
  },
};
