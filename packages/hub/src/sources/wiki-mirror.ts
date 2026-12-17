/**
 * A Confluence mirror writes its workspace (VAN-3202). A batch from its
 * connector carries the space's tree, its changed pages, or both: the tree
 * goes first (`wiki-tree.ts`), so every page has its place and its
 * document before any text names it. Each page then becomes its
 * document's one page: a link to a page of the space points at that page's
 * document, or at its item, and a link to a page the mirror does not keep
 * points back at Confluence. A picture the page shows, and a file up to a
 * document's limit, is kept with the document; a larger one stays a link to
 * Confluence. A page a rule of the mapping matches becomes an item of the
 * mirror's type instead, written as a tracker's ticket is (`mirror.ts`),
 * and related to every item of the organization whose key the page names.
 * A page kept as a document before a rule matched it becomes its item: the
 * links to its document point at the item, and the document goes. People
 * are found as the Jira mirror finds them (VAN-3090): a page's document is
 * owned by the page's maker and made when the page was, each version it
 * writes is credited to whoever wrote that Confluence version, at its time,
 * and a template page's item asks as its maker and is owned by whoever its
 * owner field names, else its maker. A read of a page the head was written
 * from credits the head again in place, never as a second version.
 */
import { masksInPage, type Ticket, type Wiki, type WikiPage } from '@vantage/connectors';
import { renderDoc } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { connectorFileKey } from '../api/push.ts';
import { ASSET_LIMITS } from '../documents/assets.ts';
import { pageFiles, readPage } from '../documents/pages.ts';
import { deleteDocument } from '../documents/delete.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { kindById } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { commit } from '../tracking/write.ts';
import { stateById } from '../tracking/store.ts';
import type { EventData } from '../tracking/state.ts';
import type { SourceRow } from './repo.ts';
import { liveMirrorBySource, mirrorTickets, writerOf } from './mirror.ts';
import { parseWikiMapping, plainMapping, ruleFor, type WikiRule } from './wiki-map.ts';
import { trackerPeople } from '../tracking/tracker-people.ts';
import { keepTree, nodesOf, pageRows, pageYaml, PAGE_FILE, savePage, type PageRow, type WikiRun } from './wiki-tree.ts';

/** What one batch did to a Confluence mirror's workspace. */
export interface WikiResult {
  readonly folders: number;
  readonly made: number;
  readonly written: number;
  readonly items: number;
  readonly restricted: number;
  readonly warnings: readonly string[];
}

/** The pictures a document shows; any other file is kept as an artifact. */
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

/** A file's path in a document: its Confluence id, then its name in the letters a path allows. */
function filePath(id: string, name: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(-80) || 'file';
  const dir = PICTURE.test(safe) ? 'assets' : 'artifacts';
  return `${dir}/${id.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${safe}`;
}

const viewPage = (site: string, id: string): string => `${site}/wiki/pages/viewpage.action?pageId=${id}`;

/** Where a link to a page of the space goes: its document's page, its item, or Confluence. */
interface Targets {
  readonly docs: ReadonlyMap<string, string>;
  readonly items: ReadonlyMap<string, string>;
}

async function targetsOf(w: WikiRun, rows: ReadonlyMap<string, PageRow>): Promise<Targets> {
  const docIds = [...rows.values()].filter((r) => !r.restricted && r.document_id).map((r) => r.document_id!);
  const itemIds = [...rows.values()].filter((r) => !r.restricted && r.item_id).map((r) => r.item_id!);
  const slugs = new Map((await w.ctx.db.query<{ id: string; slug: string }>('select id, slug from documents where id = any($1::text[])', [docIds])).map((d) => [d.id, d.slug]));
  const keys = new Map((await w.ctx.db.query<{ id: string; key: string }>('select id, key from item_rows where id = any($1::text[])', [itemIds])).map((i) => [i.id, i.key]));
  const docs = new Map<string, string>();
  const items = new Map<string, string>();
  for (const r of rows.values()) {
    if (r.restricted) continue;
    const slug = r.document_id ? slugs.get(r.document_id) : undefined;
    const key = r.item_id ? keys.get(r.item_id) : undefined;
    if (slug) docs.set(r.page_id, slug);
    if (key) items.set(r.page_id, key);
  }
  return { docs, items };
}

/** A page's links to the space's pages, pointed at their homes here. */
function relink(body: string, self: string, site: string, t: Targets): string {
  // A link to an item reads as its words and its key, which the hub links on its own.
  const out = body.replace(/\[([^\]]*)\]\(wiki:(\d+)\)/g, (all, words: string, id: string) => {
    const key = t.items.get(id);
    return key ? `${words} (${key})` : all;
  });
  return out.replace(/\]\(wiki:(\d+)\)/g, (_all, id: string) => {
    if (id === self) return '](view:page)';
    const slug = t.docs.get(id);
    return `](${slug ? `view:${slug}>page` : viewPage(site, id)})`;
  });
}

interface Kept {
  readonly files: Record<string, Uint8Array>;
  readonly artifacts: { file: string; title: string }[];
  /** Each attachment's link in the page, by its Confluence id. */
  readonly links: Map<string, string>;
  /** The files left out because the version had no room for them. */
  readonly left: readonly string[];
}

/** A file of the page the connector dropped, at its path in the document. */
interface Held {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** The page's files the connector dropped, each within a document's limit for one file. */
async function heldFiles(w: WikiRun, page: WikiPage): Promise<Held[]> {
  const out: Held[] = [];
  for (const a of page.attachments) {
    const bytes = a.sha256 && (a.size ?? 0) <= ASSET_LIMITS.fileBytes ? await w.ctx.blob.get(connectorFileKey(w.m.org_id, w.source.id, a.sha256)) : undefined;
    if (bytes && bytes.byteLength <= ASSET_LIMITS.fileBytes) out.push({ id: a.id, name: a.name, path: filePath(a.id, a.name), bytes });
  }
  return out;
}

/** The held files the document keeps within `budget` bytes, in the page's order; any other file is a link to Confluence. */
function keptFiles(page: WikiPage, held: readonly Held[], budget: number): Kept {
  const files: Record<string, Uint8Array> = {};
  const artifacts: { file: string; title: string }[] = [];
  const links = new Map(page.attachments.map((a) => [a.id, a.url]));
  const left: string[] = [];
  let total = 0;
  for (const h of held) {
    if (total + h.bytes.byteLength > budget) {
      left.push(h.name);
      continue;
    }
    files[h.path] = h.bytes;
    total += h.bytes.byteLength;
    if (h.path.startsWith('assets/')) links.set(h.id, h.path);
    else {
      artifacts.push({ file: h.path, title: h.name });
      links.set(h.id, '');
    }
  }
  return { files, artifacts, links, left };
}

/** A page's text and the files its version keeps, all within a version's limit: the text counts too, so a file it has no room for stays a link. */
function fitted(page: WikiPage, held: readonly Held[], site: string, t: Targets): { kept: Kept; text: string } {
  const bytes = (k: Kept, text: string): number => Object.values(k.files).reduce((n, f) => n + f.byteLength, new TextEncoder().encode(text).byteLength);
  let budget = ASSET_LIMITS.versionBytes;
  let kept = keptFiles(page, held, budget);
  let text = pageText(page, site, t, kept);
  for (let over = bytes(kept, text) - ASSET_LIMITS.versionBytes; over > 0 && Object.keys(kept.files).length; over = bytes(kept, text) - ASSET_LIMITS.versionBytes) {
    budget -= over;
    kept = keptFiles(page, held, budget);
    text = pageText(page, site, t, kept);
  }
  return { kept, text };
}

/**
 * The page's version, with every picture it keeps drawn by its text: a kept
 * picture the finished page does not draw (its Files list swallowed by what
 * Confluence wrote above it) would refuse the save, so it stays a link to
 * Confluence instead, and `unshown` names it.
 */
async function pageVersion(w: WikiRun, page: WikiPage, site: string, t: Targets): Promise<{ kept: Kept; text: string; unshown: string[] }> {
  let held = await heldFiles(w, page);
  const unshown: string[] = [];
  for (;;) {
    const v = fitted(page, held, site, t);
    const drawn = new Set(renderDoc('page', v.text).files);
    const lost = held.filter((h) => h.path.startsWith('assets/') && h.path in v.kept.files && !drawn.has(h.path));
    if (!lost.length) return { ...v, unshown };
    unshown.push(...lost.map((h) => h.name));
    held = held.filter((h) => !lost.includes(h));
  }
}

/** A file's name as a link's words: its brackets would end the words early, and a backslash would hide the bracket that ends them. */
const wordsOf = (name: string): string => name.replace(/\\/g, '\\\\').replace(/\[/g, '(').replace(/\]/g, ')');

/** A link's words, which may hold brackets in pairs: a masked secret is one, and a picture inside a link another. */
const WORDS = String.raw`(?:[^[\]]|\[[^[\]]*\](?:\([^)\s]*\))?)*`;

/** A picture or a link to one of the page's files, as Confluence's reader writes it. */
const ATTACHED = new RegExp(String.raw`(!?)\[(${WORDS})\]\(attachment:([^)\s]+)\)`, 'g');

/** A picture, a link, or a picture inside a link, as the page's Markdown writes it. */
const REF = new RegExp(String.raw`(!?)\[(${WORDS})\]\(([^)\s]*)\)`, 'g');

const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Where a picture is read from: a web address, an address on the site, or a file the document keeps; undefined when nothing reaches it. */
function pictureSrc(to: string, site: string, kept: ReadonlySet<string>): string | undefined {
  if (/^https?:\/\//i.test(to)) return to;
  if (to.startsWith('//')) return `https:${to}`;
  if (to.startsWith('/')) return `${site}${to}`;
  const path = decoded(to).replace(/^(\.\/)+/, '');
  return kept.has(path) ? path : undefined;
}

/**
 * The page with every reference a save refuses made safe, so a page never
 * fails over what Confluence wrote: a picture no address reaches reads as
 * its words, and a link to a heading the page does not hold keeps only its
 * words. Confluence writes both: pictures by a path on the site, and links
 * to anchors by names of its own.
 */
function mendPage(text: string, site: string, kept: ReadonlySet<string>): string {
  const headings = new Set(renderDoc('page', text).headings.map((h) => h.id));
  const mend = (s: string): string =>
    s.replace(REF, (_all, bang: string, words: string, to: string) => {
      const inner = mend(words);
      if (bang) {
        const src = pictureSrc(to, site, kept);
        return src === undefined ? inner : `![${inner}](${src})`;
      }
      return to.startsWith('#') && !headings.has(decoded(to.slice(1))) ? inner : `[${inner}](${to})`;
    });
  return mend(text);
}

/** A page's text as its document keeps it: where it came from, its body with every link pointed home, and its files, each kept picture shown. */
function pageText(page: WikiPage, site: string, t: Targets, kept: Kept): string {
  const named = new Set<string>();
  const shown = (to: string | undefined): to is string => to !== undefined && to.startsWith('assets/');
  const attached = (id: string): WikiPage['attachments'][number] | undefined => page.attachments.find((a) => a.id === id);
  const body = relink(page.body, page.id, site, t)
    .replace(ATTACHED, (_all, bang: string, words: string, id: string) => {
      named.add(id);
      const to = kept.links.get(id);
      const name = wordsOf(attached(id)?.name ?? words);
      if (to === '') return `${words || name} (kept with this page)`;
      // A picture the document does not keep is a link to Confluence, never a picture that cannot draw.
      return `${bang && shown(to) ? '!' : ''}[${words || name}](${to ?? page.url})`;
    })
    // A reference whose words no pattern reads still points where its file is, never at a path the save refuses.
    .replace(/\]\(attachment:([^)\s]+)\)/g, (_all, id: string) => {
      named.add(id);
      return `](${kept.links.get(id) || attached(id)?.url || page.url})`;
    });
  const text = mendPage(`# ${page.title}\n\n_From [Confluence](${page.url}), version ${page.version}._\n\n${body.trim()}\n`, site, new Set(Object.keys(kept.files)));
  // A kept picture the text names but never draws (a file inside a line, a picture Markdown cannot read) is listed with the rest, so the document names every file it keeps.
  const drawn = new Set(renderDoc('page', text).files);
  const rest = page.attachments.filter((a) => {
    const to = kept.links.get(a.id);
    return !named.has(a.id) || (shown(to) && !drawn.has(to));
  });
  const listed = (a: WikiPage['attachments'][number]): string => {
    const to = kept.links.get(a.id);
    const name = wordsOf(a.name);
    if (to === '') return `- ${name} (kept with this page)`;
    return shown(to) ? `- ![${name}](${to})` : `- [${name}](${to ?? a.url})`;
  };
  return rest.length ? `${text.trimEnd()}\n\n## Files\n\n${rest.map(listed).join('\n')}\n` : text;
}

/** A template page as a ticket, for the rule that matched it to place. */
function ticketOf(page: WikiPage, site: string, t: Targets): Ticket {
  const body = relink(page.body, page.id, site, t).replace(/\]\(attachment:([^)\s]+)\)/g, (_all, id: string) => `](${page.attachments.find((a) => a.id === id)?.url ?? page.url})`);
  return { key: page.id, url: page.url, title: page.title, body, created: page.created, updated: page.updated, ...(page.author ? { reporter: page.author } : {}), fields: page.fields, links: [], comments: [], attachments: page.attachments };
}

/** Relates each item a template page became to every item of the organization, outside the mirror, whose key or tracker key the page names. */
async function relateKeys(w: WikiRun, itemId: string, keys: readonly string[]): Promise<number> {
  if (!keys.length) return 0;
  const db = w.ctx.db;
  const found = await db.query<{ id: string }>('select id from item_rows where org_id = $1 and workspace_id <> $2 and (key = any($3::text[]) or ref = any($3::text[]))', [w.m.org_id, w.m.workspace_id, [...keys]]);
  const s = await stateById(db, itemId);
  const kind = s ? await kindById(db, s.kindId) : undefined;
  if (!s || !kind) return 0;
  const events: EventData[] = found.filter((f) => !s.links.some((l) => l.target === f.id)).map((f) => ({ type: 'linked' as const, rel: 'relates' as const, target: f.id }));
  if (!events.length) return 0;
  const members = await membersOf(db, w.m.org_id, kind.definition);
  await commit({ ctx: w.ctx, p: writerOf(w.source, w.m), key: undefined, quiet: true }, s.id, async () => ({ events: events.map((data) => ({ id: s.id, data })), line: `related ${s.key} to the items its page names`, key: s.key, named: (x) => namedBy(kind.definition, x, members) }));
  return events.length;
}

/** Points every kept page's link to a template page that just became an item at that item, in place of Confluence or the document it was kept as. */
async function pointAtItems(w: WikiRun, site: string, made: ReadonlyMap<string, string>, docs: ReadonlyMap<string, string>): Promise<void> {
  if (!made.size) return;
  const rows = await pageRows(w.ctx.db, w.m.workspace_id);
  const slugs = new Map((await w.ctx.db.query<{ id: string; slug: string }>('select id, slug from documents where id = any($1::text[])', [[...docs.values()]])).map((d) => [d.id, d.slug]));
  const bySlug = new Map([...docs].flatMap(([page, doc]) => (slugs.has(doc) && made.has(page) ? [[slugs.get(doc)!, made.get(page)!] as const] : [])));
  const gone = new Set(docs.values());
  for (const r of rows.values()) {
    if (r.restricted || !r.document_id || r.version === null || gone.has(r.document_id)) continue;
    const doc = await documentById(w.ctx.db, r.document_id);
    const head = doc ? await headVersion(w.ctx.db, doc) : undefined;
    const was = head ? await readPage(w.ctx, head, PAGE_FILE) : undefined;
    if (!doc || !head || was === undefined) continue;
    const now = was.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (all, words: string, to: string) => {
      const id = to.startsWith(`${site}/wiki/pages/viewpage.action?pageId=`) ? to.slice(to.indexOf('=') + 1) : undefined;
      const key = id ? made.get(id) : to.startsWith('view:') ? bySlug.get(to.slice(5).replace(/>page$/, '')) : undefined;
      return key ? `${words} (${key})` : all;
    });
    if (now !== was) await savePage(w, doc.id, head.yaml, pageFiles({ [PAGE_FILE]: now }), 'links to template pages point at their items', 'carry');
  }
}

/** Takes away the documents of pages that are items now; the item holds what the page holds. */
async function dropDocuments(w: WikiRun, docs: ReadonlyMap<string, string>): Promise<void> {
  for (const [page, id] of docs) {
    const doc = await documentById(w.ctx.db, id);
    if (doc) await deleteDocument(w.ctx, { orgId: w.m.org_id, userId: w.m.started_by ?? `connector:${w.source.id}`, who: `connector:${w.source.id}`, surface: 'worker' }, doc);
    await w.ctx.db.query('update workspace_mirror_pages set document_id = null where workspace_id = $1 and page_id = $2', [w.m.workspace_id, page]);
  }
}

/** Writes the batch's template pages as items, one rule at a time; answers how many it wrote and what went wrong. */
async function writeItems(w: WikiRun, pages: readonly { page: WikiPage; rule: WikiRule }[], site: string, observed: string | undefined, warnings: string[]): Promise<number> {
  let items = 0;
  const before = await pageRows(w.ctx.db, w.m.workspace_id);
  const t = await targetsOf(w, before);
  const fresh = new Map<string, string>();
  // The documents of pages kept as pages before a rule matched them, by page.
  const docs = new Map<string, string>();
  for (const rule of w.rules) {
    const mine = pages.filter((x) => x.rule === rule);
    if (!mine.length) continue;
    const r = await mirrorTickets(w.ctx, w.source, mine.map((x) => ticketOf(x.page, site, t)), observed, rule.mapping);
    // A rule that names no state places none, so a page without one is no miss.
    const unmapped = Object.entries(r.unmapped).filter(([what]) => rule.stated || !what.startsWith('state '));
    warnings.push(...r.warnings, ...unmapped.map(([what, values]) => `the mapping does not place ${what}: ${Object.keys(values).slice(0, 10).join(', ')}`));
    items += r.created + r.changed;
    const made = await w.ctx.db.query<{ id: string; ref: string }>('select id, ref from item_rows where workspace_id = $1 and ref = any($2::text[])', [w.m.workspace_id, mine.map((x) => x.page.id)]);
    for (const { id, ref } of made) {
      const page = mine.find((x) => x.page.id === ref)!.page;
      await w.ctx.db.query('update workspace_mirror_pages set item_id = $3, version = $4, masked = $5 where workspace_id = $1 and page_id = $2', [w.m.workspace_id, ref, id, page.version, masksInPage(page)]);
      const doc = before.get(ref)?.document_id;
      if (doc) docs.set(ref, doc);
      if (!before.get(ref)?.item_id || doc) fresh.set(ref, id);
      await relateKeys(w, id, page.keys).catch((err: unknown) => warnings.push(`${page.title}: its keys were not related: ${(err as Error).message}`));
    }
  }
  const keys = new Map((await w.ctx.db.query<{ id: string; key: string }>('select id, key from item_rows where id = any($1::text[])', [[...fresh.values()]])).map((i) => [i.id, i.key]));
  const made = new Map([...fresh].flatMap(([page, id]) => (keys.has(id) ? [[page, keys.get(id)!] as const] : [])));
  await pointAtItems(w, site, made, docs);
  await dropDocuments(w, docs);
  return items;
}

/** The hub person a page names, as the Jira mirror finds one; null for nobody, or for an account that is no person. */
async function userOf(w: WikiRun, who: WikiPage['author'], url: string): Promise<string | null> {
  const o = await w.people(who, url);
  return o?.kind === 'user' ? o.id : null;
}

/** A page's document is owned by the page's creator and made when the page was. */
async function ownDocument(w: WikiRun, documentId: string, creator: string | null, created: string): Promise<void> {
  const at = Number.isNaN(Date.parse(created)) || Date.parse(created) <= 0 ? null : created;
  await w.ctx.db.query('update documents set created_by = $2, created_at = coalesce($3::timestamptz, created_at) where id = $1 and (created_by is distinct from $2 or ($3::timestamptz is not null and created_at is distinct from $3::timestamptz))', [documentId, creator, at]);
}

/** The most owed pages a run is asked to read again; more wait for the runs after. */
const OWED_AT_ONCE = 200;

/**
 * Keeps which pages the hub owes: a page this batch carried that it could
 * not save is owed, with why, and one it saved owes nothing; a page gone
 * from the tree owes nothing either. Its connector reads every owed page
 * again first on each run until it saves (`unsavedPages`), so one page
 * never holds back the rest, and each run's warnings name it.
 */
async function keepOwed(w: WikiRun, carried: readonly WikiPage[], failed: ReadonlyMap<string, string>, tree: readonly string[] | undefined): Promise<string[]> {
  const db = w.ctx.db;
  const ws = w.m.workspace_id;
  const saved = carried.filter((p) => !failed.has(p.id)).map((p) => p.id);
  if (saved.length) await db.query('update workspace_mirror_pages set unsaved = null where workspace_id = $1 and page_id = any($2::text[]) and unsaved is not null', [ws, saved]);
  for (const [id, why] of failed) await db.query('update workspace_mirror_pages set unsaved = $3 where workspace_id = $1 and page_id = $2', [ws, id, why.slice(0, 500)]);
  if (tree) await db.query('update workspace_mirror_pages set unsaved = null where workspace_id = $1 and unsaved is not null and not (page_id = any($2::text[]))', [ws, [...tree]]);
  return carried.filter((p) => failed.has(p.id)).map((p) => `${p.title}: not saved, and read again each run until it saves: ${failed.get(p.id)}`);
}

/** The pages a Confluence mirror's source owes the hub, for its next run to read again. */
export async function unsavedPages(db: AppContext['db'], sourceId: string): Promise<string[]> {
  const rows = await db.query<{ page_id: string }>(
    `select p.page_id from workspace_mirror_pages p join workspace_mirrors m on m.workspace_id = p.workspace_id where m.source_id = $1 and m.live and m.tracker = 'confluence' and p.unsaved is not null and not p.restricted order by p.page_id limit ${OWED_AT_ONCE}`,
    [sourceId],
  );
  return rows.map((r) => r.page_id);
}

/** Writes one batch of a Confluence mirror into its workspace. */
export async function mirrorWiki(ctx: AppContext, source: SourceRow, wiki: Wiki, observed?: string): Promise<WikiResult> {
  const warnings: string[] = [];
  const empty = { folders: 0, made: 0, written: 0, items: 0, restricted: 0 };
  const m = await liveMirrorBySource(ctx.db, source.id);
  if (!m || m.tracker !== 'confluence') return { ...empty, warnings: [`${source.slug} sent a Confluence space, but it writes no live Confluence mirror; nothing was written`] };
  const w: WikiRun = { ctx, m, source, rules: parseWikiMapping(m.mapping).items, people: trackerPeople(ctx, writerOf(source, m), plainMapping(), {}, { make: true }) };
  const tree = wiki.tree ? await keepTree(w, wiki) : { folders: 0, made: 0, restricted: 0, lines: [] };
  warnings.push(...tree.lines);
  const rows = await pageRows(ctx.db, m.workspace_id);
  const nodes = nodesOf(rows);
  const site = wiki.site.replace(/\/$/, '');
  const items: { page: WikiPage; rule: WikiRule }[] = [];
  const docs: WikiPage[] = [];
  for (const page of wiki.pages ?? []) {
    const row = rows.get(page.id);
    const node = nodes.get(page.id);
    if (!row || !node) warnings.push(`${page.title}: the tree has not named this page yet; it waits for the next run`);
    else if (row.restricted) continue;
    else {
      const rule = ruleFor(w.rules, node, nodes);
      if (rule) items.push({ page, rule });
      else docs.push(page);
    }
  }
  // Items first, so a page that links to a template page links to its item.
  const itemCount = items.length ? await writeItems(w, items, site, observed, warnings) : 0;
  const failed = new Map<string, string>();
  if (items.length) {
    const after = await pageRows(ctx.db, m.workspace_id);
    for (const { page } of items) if (after.get(page.id)?.version !== page.version) failed.set(page.id, 'its item was not written');
  }
  const t = docs.length ? await targetsOf(w, await pageRows(ctx.db, m.workspace_id)) : { docs: new Map(), items: new Map() };
  let written = 0;
  for (const page of docs) {
    const row = rows.get(page.id)!;
    try {
      const { kept, text, unshown } = await pageVersion(w, page, site, t);
      if (unshown.length) warnings.push(`${page.title}: ${unshown.length} pictures its text cannot show stay links to Confluence: ${unshown.slice(0, 10).join(', ')}${unshown.length > 10 ? ` and ${unshown.length - 10} more` : ''}`);
      if (kept.left.length) warnings.push(`${page.title}: ${kept.left.length} files pass a version's limit of ${ASSET_LIMITS.versionBytes} bytes and stay links to Confluence: ${kept.left.slice(0, 10).join(', ')}${kept.left.length > 10 ? ` and ${kept.left.length - 10} more` : ''}`);
      const editor = await userOf(w, page.editor ?? page.author, page.url);
      const id = await savePage(w, row.document_id ?? undefined, pageYaml(page.title, kept.artifacts), { ...kept.files, ...pageFiles({ [PAGE_FILE]: text }) }, `kept from Confluence version ${page.version}`, { userId: editor, at: page.updated });
      await ownDocument(w, id, await userOf(w, page.author, page.url), page.created);
      await ctx.db.query('update workspace_mirror_pages set document_id = $3, version = $4, masked = $5 where workspace_id = $1 and page_id = $2', [m.workspace_id, page.id, id, page.version, masksInPage(page)]);
      written++;
    } catch (err) {
      failed.set(page.id, (err as Error).message);
    }
  }
  const owed = await keepOwed(w, [...items.map((x) => x.page), ...docs], failed, wiki.tree?.map((n) => n.id));
  warnings.push(...owed);
  ctx.log.info('mirror.wiki.written', { workspaceId: m.workspace_id, sourceId: source.id, folders: tree.folders, made: tree.made, restricted: tree.restricted, written, items: itemCount, failed: failed.size, owed: owed.length, warned: warnings.length });
  return { folders: tree.folders, made: tree.made, written, items: itemCount, restricted: tree.restricted, warnings };
}

/** What a Confluence mirror says of what it kept: its pages, the restricted ones it left out, and the pages whose text had values shaped like secrets masked, for the space's owner to rotate. */
export interface WikiFacts {
  readonly pages: number;
  readonly restricted: number;
  readonly masked: readonly { readonly title: string; readonly url: string; readonly count: number }[];
}

export async function wikiFacts(db: AppContext['db'], workspaceId: string): Promise<WikiFacts> {
  const rows = await db.query<{ title: string; url: string; restricted: boolean; masked: number; kind: string }>('select title, url, restricted, masked, kind from workspace_mirror_pages where workspace_id = $1 order by title', [workspaceId]);
  const pages = rows.filter((r) => r.kind === 'page');
  return { pages: pages.length, restricted: pages.filter((r) => r.restricted).length, masked: pages.filter((r) => r.masked > 0).map((r) => ({ title: r.title, url: r.url, count: r.masked })) };
}

/** The lines a Confluence mirror's page says of what did not come across as it is. */
export function wikiLines(f: WikiFacts): string[] {
  return [
    ...(f.restricted ? [`${f.restricted} of ${f.pages} pages are restricted in Confluence and are not carried (VAN-2033)`] : []),
    ...(f.masked.length ? [`Values shaped like secrets were masked in ${f.masked.length} pages; rotate them in Confluence: ${f.masked.slice(0, 20).map((m) => `${m.title} (${m.count})`).join(', ')}`] : []),
  ];
}
