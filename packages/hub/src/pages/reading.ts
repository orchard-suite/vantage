/**
 * What to read before work on one thing (VAN-3047): one bounded list for a
 * box, a repository, or an item, in the order of its authority. The lines
 * of the standard come first, then the records, then the pages, the fresh
 * ones before those out of date. Each entry is an address with its size,
 * never its text, and a page out of date says why. Everything comes from
 * the link index and is what the reader may open.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessView, documentShown, readerNarrowing } from '../access/narrowing.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import type { Attachment } from '../documents/assets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { pageBytes } from '../decisions/citations.ts';
import { badRequest, HttpError } from '../http.ts';
import { bindingOf } from '../standards/inherit.ts';
import { scopeName } from '../standards/model.ts';
import { STANDARD, standardRead } from '../standards/text.ts';
import { thingAt } from '../identity/things.ts';
import { RECORD } from '../text/address.ts';
import { documentLink, itemLink, recordLink, titledLink } from '../text/links.ts';
import { requireDocumentAt } from '../text/things.ts';
import { findItem } from '../tracking/access.ts';
import { climbers, climbReach, type ClimbReach } from '../tracking/climb.ts';
import { docPages, MapAssetSource } from '@vantage/render';
import { STALE_NOW, type KeepRow } from './kept.ts';
import { shownReasons, staleWords } from './read.ts';

/** The most of each kind one list names. */
export const READING_MAX = { positions: 5, records: 6, pages: 6 } as const;

/** What a list is about, and what the link index says of it: records and pages, the nearest first. */
interface Subject {
  readonly title: string;
  /** The space whose standard binds it. */
  readonly workspaceId?: string;
  /** The scope whose standard binds it, where it names one of its own. */
  readonly scope?: string | null;
  readonly records: readonly string[];
  readonly pages: readonly PageRef[];
}

/** A page that speaks of the subject: a document, and the view that shows the page where one is known. */
interface PageRef {
  readonly document: string;
  readonly view?: string;
}

/** `host/owner/name`: its first step is a host, which no space's slug looks like. */
const REPOSITORY = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?\/[^\s#]+$/i;

const HELP = 'a reading list is for a box (reading/shop/map#orders-api), a repository (reading/github.com/acme/shop), or an item (reading/SW-12)';

/** The pages of a document that name any of the boxes, by their views. */
async function pagesNaming(ctx: AppContext, orgId: string, documentId: string, boxes: ReadonlySet<string>): Promise<PageRef[]> {
  const v = await maybe<{ yaml: string; imports: ImportMap; attachments: Attachment[] }>(ctx.dbRead, 'select v.yaml, v.imports, v.attachments from documents d join versions v on v.id = d.head_version_id where d.id = $1', [documentId]);
  const model = v && loadStored(v.yaml, v.imports).model;
  if (!v || !model) return [];
  const pages = docPages(model, new MapAssetSource({ ...(await pageBytes(ctx, orgId, v.attachments)) }));
  const away = await ctx.dbRead.query<{ document: string; view: string }>("select distinct source_id as document, place_id as view from links where target_id = $1 and rel = 'box' and target_ref = any($2::text[])", [documentId, [...boxes]]);
  return [...[...pages].filter(([, page]) => page.nodes.some((n) => boxes.has(n))).map(([view]) => ({ document: documentId, view })), ...away];
}

async function aboutBox(ctx: AppContext, p: Principal, place: string, box: string): Promise<Subject> {
  const [workspace, document, ...rest] = place.split('/');
  if (!workspace || !document || rest.length) throw badRequest(HELP);
  const { ws, doc, head } = await requireDocumentAt(ctx, p, { workspace, document }, 'viewer');
  const model = loadStored(head.yaml, head.imports).model;
  // A box that took another id is found by the one it held.
  const id = model?.nodes.has(box) ? box : (await thingAt(ctx.dbRead, p.orgId, ['box'], doc.id, box))?.thing.name;
  const node = id === undefined ? undefined : model?.nodes.get(id);
  if (!node) throw new HttpError(404, `${ws.slug}/${doc.slug} has no box ${box}; vantage_outline ${ws.slug}/${doc.slug} lists them`);
  const records = await ctx.dbRead.query<{ id: string }>(
    `select target_id as id from links where source_id = $1 and rel = 'cites' and place_kind = 'box' and place_id = $2 and target_id is not null
     union select decision_id from decision_links where document_id = $1 and target_kind = 'box' and target_id = $2`,
    [doc.id, node.id],
  );
  return { title: `${node.name}, a box in [${doc.name}](${documentLink(ctx, ws.slug, doc.slug)})`, workspaceId: ws.id, records: records.map((r) => r.id), pages: await pagesNaming(ctx, p.orgId, doc.id, new Set([node.id])) };
}

async function aboutRepository(ctx: AppContext, p: Principal, repository: string, reach: ClimbReach): Promise<Subject> {
  const docs = await ctx.dbRead.query<{ id: string; workspace_id: string }>(
    'select d.id, d.workspace_id from page_keep k join documents d on d.id = k.document_id where k.org_id = $1 and lower(k.repository) = lower($2) and d.workspace_id = any($3::text[]) order by d.created_at',
    [p.orgId, repository, [...reach.workspaces]],
  );
  // The records most of its documents' boxes and pages cite come first.
  const records = await ctx.dbRead.query<{ id: string }>("select target_id as id from links where source_id = any($1::text[]) and rel = 'cites' and target_id is not null group by target_id order by count(*) desc, target_id", [docs.map((d) => d.id)]);
  return { title: repository, ...(docs[0] ? { workspaceId: docs[0].workspace_id } : {}), records: records.map((r) => r.id), pages: docs.map((d) => ({ document: d.id })) };
}

async function aboutItem(ctx: AppContext, p: Principal, key: string, reach: ClimbReach): Promise<Subject> {
  const { item, kind } = await findItem(ctx, p, key);
  const chain = await climbers(ctx, p, reach, { id: item.id, parentId: item.links.find((l) => l.rel === 'part-of')?.target ?? null, workspaceId: item.workspaceId, scope: item.scope });
  const records = await ctx.dbRead.query<{ id: string }>(
    `select x.id from (select l.item_id, l.target as id from item_links l where l.rel = 'decision' and l.item_id = any($1::text[])
                       union select c.source_id, c.target_id from links c where c.source_kind = 'item' and c.rel = 'cites' and c.target_id is not null and c.source_id = any($1::text[])) x
      group by x.id order by min(array_position($1::text[], x.item_id)), x.id`,
    [chain],
  );
  const named = await ctx.dbRead.query<{ document: string; view: string }>("select distinct source_id as document, place_id as view from links where target_id = $1 and rel in ('names', 'embed') and source_kind = 'document'", [item.id]);
  const boxes = new Map<string, Set<string>>();
  for (const l of item.links) {
    const at = l.target.indexOf('#');
    if (at > 0 && ['box', 'view', 'adds', 'changes'].includes(l.rel)) boxes.set(l.target.slice(0, at), new Set([...(boxes.get(l.target.slice(0, at)) ?? []), l.target.slice(at + 1)]));
  }
  const near = await Promise.all([...boxes].slice(0, READING_MAX.pages).map(([document, ids]) => pagesNaming(ctx, p.orgId, document, ids)));
  const space = (await maybe<{ slug: string }>(ctx.dbRead, 'select slug from workspaces where id = $1', [item.workspaceId]))?.slug ?? kind.address.split('/')[0]!;
  return { title: titledLink(item.key, item.title, itemLink(ctx, space, item.key)), workspaceId: item.workspaceId, scope: item.scope, records: records.map((r) => r.id), pages: [...named, ...near.flat()] };
}

interface RecordRow {
  readonly id: string;
  readonly ref: string;
  readonly title: string;
  readonly status: string;
  readonly slug: string;
  readonly bytes: number;
}

/** The records in force: one that was superseded is read as the one that took its place, and one that was turned down is not read. */
async function recordsOf(ctx: AppContext, reach: ClimbReach, ids: readonly string[]): Promise<RecordRow[]> {
  if (!ids.length) return [];
  const rows = await ctx.dbRead.query<RecordRow>(
    `select d.id, g.prefix || '-' || lpad(d.number::text, 4, '0') as ref, d.title, d.status, w.slug,
            octet_length(d.title) + octet_length(d.context) + octet_length(d.decision) + octet_length(d.design) + octet_length(d.consequences) + octet_length(d.alternatives::text) as bytes
       from (select coalesce(o.superseded_by_id, o.id) as id, min(x.n) as n from unnest($1::text[]) with ordinality x(id, n) join decisions o on o.id = x.id group by 1) s
       join decisions d on d.id = s.id join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id
      where g.workspace_id = any($2::text[]) and d.status in ('accepted', 'proposed') order by (d.status = 'accepted') desc, s.n`,
    [ids, [...reach.workspaces]],
  );
  return rows;
}

interface PageRow extends Pick<KeepRow, 'document_id' | 'reasons' | 'due_at' | 'confirmed_at'> {
  readonly id: string;
  readonly workspace_id: string;
  readonly slug: string;
  readonly name: string;
  readonly space: string;
  readonly path: string | null;
  readonly size: string | number | null;
  readonly stale: boolean;
}

/** The pages the reader may open, the fresh first and then the last read whole or changed; one row a document, at the page that speaks of the subject. */
async function pagesOf(ctx: AppContext, p: Principal, reach: ClimbReach, refs: readonly PageRef[]): Promise<PageRow[]> {
  if (!refs.length) return [];
  const rows = await ctx.dbRead.query<PageRow>(
    `select distinct on (d.id) d.id, k.document_id, d.workspace_id, d.slug, d.name, w.slug as space, t.path, ${STALE_NOW} as stale, k.reasons, k.due_at, k.confirmed_at,
            coalesce((select sum((a ->> 'size')::bigint) from jsonb_array_elements(v.attachments) a where case when t.path is null then a ->> 'path' ilike '%.md' else a ->> 'path' = t.path end), octet_length(v.yaml)) as size
       from unnest($2::text[], $3::text[]) with ordinality r(document, view, n)
       join page_keep k on k.document_id = r.document join documents d on d.id = r.document join workspaces w on w.id = d.workspace_id
       left join versions v on v.id = d.head_version_id
       left join things t on t.home_id = d.id and t.kind = 'view' and t.name = r.view and t.deleted_at is null
       ${accessView('$1', '$4', '$5')}
      where d.workspace_id = any($1::text[]) and not d.archived and ${documentShown('d')} order by d.id, r.n`,
    [[...reach.workspaces], refs.map((r) => r.document), refs.map((r) => r.view ?? null), p.userId, [...p.teamIds]],
  );
  const near = new Map(refs.map((r, i) => [r.document, refs.length - i]));
  const out: PageRow[] = [];
  for (const r of rows.sort((a, b) => Number(a.stale) - Number(b.stale) || (b.confirmed_at?.getTime() ?? 0) - (a.confirmed_at?.getTime() ?? 0) || near.get(b.id)! - near.get(a.id)!)) {
    // A page kept from the reader is not named to them.
    if (r.path !== null && (await readerNarrowing(ctx.dbRead, p, r))?.pages.has(r.path)) continue;
    out.push(r);
  }
  return out;
}

const bytes = (n: string | number | null): string => `${Number(n ?? 0).toLocaleString('en-US')} bytes`;
/** The words for what a full list left out. */
const cut = (n: number, one: string, more: string): string[] => (n > 0 ? [`- ${n} more ${one}${n === 1 ? '' : 's'} left out. ${more}`] : []);

/** The standard that binds the subject: the lines the records above stand behind, and the edition whole. */
async function positionsOf(ctx: AppContext, p: Principal, reach: ClimbReach, s: Subject, records: readonly RecordRow[]): Promise<string[]> {
  if (!reach.standards || !s.workspaceId) return [];
  const name = s.scope ?? scopeName(await bindingOf(ctx.db, p.orgId, s.workspaceId));
  const { thing, edition } = await standardRead(ctx, p, name);
  if (!edition) return [`- ${STANDARD}/${name}: no edition is published yet`];
  const at = `${STANDARD}/${name}@${edition.version}`;
  const mine = new Set(records.map((r) => r.id));
  const lines = edition.body.lines.filter((l) => mine.has(l.record) && l.held === undefined);
  return [
    ...lines.slice(0, READING_MAX.positions).map((l) => `- ${l.position.line} (${l.position.binding}, ${titledLink(l.ref, l.title, recordLink(ctx, l.workspace, l.ref))})`),
    `- ${at}: ${lines.length > READING_MAX.positions ? `${lines.length - READING_MAX.positions} more of them, and ` : ''}every line that binds here, ${bytes(new TextEncoder().encode(thing.text).length)}`,
  ];
}

/** The reading list at `reading/<of>`, as text. */
export async function readingThing(ctx: AppContext, p: Principal, of: string): Promise<{ address: string; version: string; text: string }> {
  const text = of.trim();
  const hash = text.indexOf('#');
  const reach = await climbReach(ctx, p);
  let s: Subject;
  if (hash > 0) s = await aboutBox(ctx, p, text.slice(0, hash), text.slice(hash + 1));
  else if (RECORD.test(text)) s = await aboutItem(ctx, p, text, reach);
  else if (REPOSITORY.test(text)) s = await aboutRepository(ctx, p, text.replace(/\.git$/, ''), reach);
  else throw badRequest(HELP);
  const records = await recordsOf(ctx, reach, s.records);
  // A page that cites a record the subject rests on speaks of it too, after those that name it.
  const citing = records.length
    ? await ctx.dbRead.query<{ document: string; view: string }>("select distinct source_id as document, place_id as view from links where target_id = any($1::text[]) and source_kind = 'document' and rel in ('cites', 'names') and place_kind in ('page', 'view')", [records.map((r) => r.id)])
    : [];
  const [positions, pages] = await Promise.all([positionsOf(ctx, p, reach, s, records), pagesOf(ctx, p, reach, [...s.pages, ...citing])]);
  const shown = pages.slice(0, READING_MAX.pages);
  const why = await shownReasons(ctx, p, shown);
  const part = (title: string, lines: readonly string[]): string[] => (lines.length ? ['', `## ${title}`, '', ...lines] : []);
  const lines = [
    `# What to read about ${s.title}`,
    '',
    records.length || pages.length ? 'Read them in this order: a line of the standard settles what a record says, and a record settles what a page says.' : `Nothing here speaks of it yet.${REPOSITORY.test(text) && hash < 0 ? ' A document speaks of a repository when its docs.repository names it (guide#docs-that-stay-true).' : ''}`,
    ...part('Positions', positions),
    ...part('Records', [
      ...records.slice(0, READING_MAX.records).map((r) => `- ${titledLink(r.ref, r.title, recordLink(ctx, r.slug, r.ref))}: ${r.status}, ${bytes(r.bytes)}`),
      ...cut(records.length - READING_MAX.records, 'record', `vantage_find in: ${records[0] ? records[0].ref.split('-')[0]! : ''}`),
    ]),
    ...part('Pages', [
      ...shown.map((r) => {
        const at = `${r.space}/${r.slug}`;
        const says = why.get(r.id)!;
        const state = says.length ? staleWords(says, at) : r.confirmed_at ? `fresh, confirmed ${dayOf(r.confirmed_at)}` : 'fresh';
        return `- [${r.name}](${documentLink(ctx, r.space, r.slug)}) at ${at}${r.path ? `/${r.path}` : ''}: ${bytes(r.size)}, ${state}`;
      }),
      ...cut(pages.length - READING_MAX.pages, 'page', 'They are the least fresh.'),
    ]),
  ];
  return { address: `reading/${text}`, version: String(Date.now()), text: `${lines.join('\n')}\n` };
}
