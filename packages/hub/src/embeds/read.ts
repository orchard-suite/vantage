/**
 * An embed as its reader sees it (VAN-3047): read when they read the page,
 * with what they may see. A view's picture and a page's section come from
 * the head version as the reader may read it; a roadmap look and a slide
 * are drawn for them; an item, a record, a set of items, and a line of a
 * standard are read through the same doors their own pages use. What the
 * reader may not open says only that, what is gone says so, and what was
 * just saved says that it is being drawn.
 */
import { boxNames } from '@vantage/model';
import { renderDoc, renderLine } from '@vantage/render';
import { PublicationSchema } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceForDocument } from '../bundles/door.ts';
import { loadStored } from '../documents/model.ts';
import { headVersion } from '../documents/repo.ts';
import { documentFollowing } from '../identity/documents.ts';
import { thingById, type Thing } from '../identity/things.ts';
import { readDecision } from '../decisions/read.ts';
import { HttpError } from '../http.ts';
import { hubProducer } from '../publishing/producer.ts';
import { lineText, standardRead } from '../standards/text.ts';
import { documentLink, itemLink, recordLink, standardLink } from '../text/links.ts';
import { get } from '../tracking/read.ts';
import { runQuery } from '../tracking/query-read.ts';
import { savedLink, savedQuery } from '../tracking/saved-query.ts';
import { WORK_LIST } from '../web/orchestrate-work-model.ts';
import { headBundle } from '../web/bundle-serve.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { sectionHtml, standingAlone, type Source } from './html.ts';
import { linesNamed, targetOf } from './target.ts';

/** One row of an embedded set of items. */
export interface EmbedRow {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly class: string;
}

/** An embed drawn for one reader. */
export type EmbedAnswer = { readonly address: string } & (
  | { readonly status: 'closed' | 'gone' | 'drawing' }
  | {
      readonly status: 'ok';
      readonly kind: 'view' | 'box' | 'section' | 'slide' | 'item' | 'record' | 'query' | 'line';
      /** What it is called: its key first, where it has one. */
      readonly key?: string;
      readonly title: string;
      readonly url?: string;
      /** What it says of itself in a few words: a state, an owner, a count. */
      readonly facts?: readonly string[];
      /** An item's class, which colors its state. */
      readonly class?: string;
      readonly html?: string;
      readonly svg?: string;
      /** The theme the picture was drawn in. */
      readonly theme?: 'light' | 'dark';
      readonly rows?: readonly EmbedRow[];
      /** How many more rows the set holds. */
      readonly more?: number;
    }
);

/** The most embeds one page asks for at a time. */
export const EMBEDS_MAX = 40;
/** The rows an embedded set shows before it links the rest. */
const ROWS = 10;

type Shown = Extract<EmbedAnswer, { status: 'ok' }>;

interface BundleView {
  readonly id: string;
  readonly kind: string;
  readonly title?: string;
  readonly svg?: string;
  readonly doc?: { readonly html: string };
}

/** One slide of a deck, or one roadmap look, drawn for the reader alone. */
async function drawn(ctx: AppContext, p: Principal, source: Source, view: string, slide: string | undefined): Promise<string | undefined> {
  const version = await headVersion(ctx.dbRead, source.document);
  if (!version) return undefined;
  const stamp = { title: source.document.name, version: version.id, publishedAt: new Date().toISOString() };
  const publication = PublicationSchema.parse({ id: `embed-${source.document.id}`, document: source.document.id, formats: ['svg'], views: [view], target: 'download', config: {}, titleBlock: false, theme: 'light' });
  const files = await hubProducer(ctx, { document: source.document, version, stamp, reader: p, slide, onWarning: () => undefined })({ publication, stamp });
  const svg = files.find((f) => f.kind === 'svg');
  return svg && new TextDecoder().decode(svg.bytes);
}

/** The document a view, a page, or a section is in, and the view that shows it. */
async function placeOf(ctx: AppContext, orgId: string, thing: Thing): Promise<{ readonly documentId: string; readonly view?: string; readonly file?: string; readonly section?: string } | undefined> {
  if (thing.kind === 'view') return { documentId: thing.home_id, view: thing.name };
  if (thing.kind === 'page') return { documentId: thing.home_id, file: thing.name };
  const home = await thingById(ctx.dbRead, orgId, thing.home_id);
  const at = home && (await placeOf(ctx, orgId, home));
  return at && { ...at, section: thing.name };
}

async function documentPart(ctx: AppContext, p: Principal, thing: Thing): Promise<Shown | 'drawing' | undefined> {
  const at = await placeOf(ctx, p.orgId, thing);
  const doc = at && (await ctx.dbRead.query<{ slug: string; workspace_id: string }>('select slug, workspace_id from documents where id = $1 and org_id = $2', [at.documentId, p.orgId]))[0];
  const space = doc && (await workspaceById(ctx.db, doc.workspace_id));
  if (!at || !doc || !space) return undefined;
  // The same door a reader of the document itself comes through.
  const { workspace, document } = await documentFollowing(ctx.db, p, await workspaceForDocument(ctx.db, p, space.slug, 'viewer'), doc.slug, 'viewer');
  const read = await headBundle(ctx, { document }, { reader: p });
  // Saved, and its picture is not drawn yet: it stands, so it is never called gone.
  if (!read) return 'drawing';
  const { views = [], theme = 'light' } = JSON.parse(read.json) as { views?: BundleView[]; theme?: 'light' | 'dark' };
  const viewId = at.view ?? (await ctx.dbRead.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null limit 1", [document.id, at.file ?? '']))[0]?.name;
  const view = views.find((v) => v.id === viewId);
  if (!view) return undefined;
  const base = documentLink(ctx, workspace.slug, document.slug);
  const source: Source = { document, base, views };
  const url = `${base}#${encodeURIComponent(view.id)}`;
  const address = `${workspace.slug}/${document.slug}`;
  if (view.kind === 'doc') {
    const anchor = at.section;
    const cut = anchor === undefined ? { title: undefined, html: view.doc?.html ?? '' } : sectionHtml(view.doc?.html ?? '', anchor);
    if (!cut) return undefined;
    return { address: '', status: 'ok', kind: 'section', title: cut.title ?? view.title ?? document.name, url: anchor === undefined ? url : `${url}/${encodeURIComponent(anchor)}`, facts: [cut.title === undefined ? address : `from ${document.name}`], html: standingAlone(cut.html, source) };
  }
  if (view.kind === 'deck') {
    const svg = await drawn(ctx, p, source, view.id, at.section ?? '1');
    return svg === undefined ? undefined : { address: '', status: 'ok', kind: 'slide', title: view.title ?? document.name, url: at.section === undefined ? url : `${url}/${encodeURIComponent(at.section)}`, facts: [document.name], svg, theme: 'light' };
  }
  // A roadmap look and a goal tree are drawn from the items this reader may see; a picture is the version's own.
  const live = view.kind === 'roadmap' || view.kind === 'goals';
  const svg = live ? await drawn(ctx, p, source, view.id, undefined) : view.svg;
  return svg === undefined ? undefined : { address: '', status: 'ok', kind: 'view', title: view.title ?? document.name, url, facts: [document.name], svg, theme: live ? 'light' : theme };
}

/** A box, or a mark on a whiteboard, as it reads now: its name, what it says of itself, and its facts. */
async function boxShown(ctx: AppContext, p: Principal, thing: Thing): Promise<Shown | undefined> {
  const doc = (await ctx.dbRead.query<{ slug: string; workspace_id: string }>('select slug, workspace_id from documents where id = $1 and org_id = $2', [thing.home_id, p.orgId]))[0];
  const space = doc && (await workspaceById(ctx.db, doc.workspace_id));
  if (!doc || !space) return undefined;
  const { workspace, document } = await documentFollowing(ctx.db, p, await workspaceForDocument(ctx.db, p, space.slug, 'viewer'), doc.slug, 'viewer');
  const head = await headVersion(ctx.dbRead, document);
  const model = head && loadStored(head.yaml, head.imports).model;
  const title = model && boxNames(model).get(thing.name);
  if (title === undefined) return undefined;
  const n = model!.nodes.get(thing.name);
  const facts = n ? [...(n.subtitle ? [n.subtitle] : []), ...n.facts.map((f) => (f.label ? `${f.label}: ${f.value}` : f.value)), `in ${document.name}`] : [`on ${document.name}`];
  return { address: '', status: 'ok', kind: 'box', title, url: `${documentLink(ctx, workspace.slug, document.slug)}#${encodeURIComponent(thing.name)}`, facts, ...(n?.description ? { html: renderDoc('', n.description).html } : {}) };
}

async function itemShown(ctx: AppContext, p: Principal, id: string): Promise<Shown | undefined> {
  const at = (await ctx.dbRead.query<{ key: string; slug: string }>('select i.key, w.slug from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = $2', [p.orgId, id]))[0];
  if (!at) return undefined;
  const got = (await get(ctx, p, [at.key]))[0];
  if (!got || 'error' in got || 'unchanged' in got) throw new HttpError(403, 'closed');
  const x = 'card' in got ? got.card : got.view;
  const workspace = at.slug;
  const owner = 'owner' in x && typeof x.owner === 'string' ? [x.owner] : [];
  return { address: '', status: 'ok', kind: 'item', key: x.key, title: x.title, url: itemLink(ctx, workspace, x.key), facts: [x.stateText, ...owner], ...('class' in x ? { class: x.class } : {}) };
}

async function recordShown(ctx: AppContext, p: Principal, ref: string): Promise<Shown> {
  const d = await readDecision(ctx, p, ref);
  const by = d.supersededBy ? [`superseded by ${d.supersededBy.ref}`] : [d.status];
  return { address: '', status: 'ok', kind: 'record', key: d.ref, title: d.title, url: recordLink(ctx, d.workspace, d.ref), facts: [...by, ...(d.decidedOn ? [`decided ${d.decidedOn}`] : [])], html: renderDoc('', d.decision).html.replace(/ data-anchor="[^"]*"/g, '') };
}

async function setShown(ctx: AppContext, p: Principal, text: string, name: string | undefined, url: string): Promise<Shown> {
  const a = await runQuery(ctx, p, text, { publicly: true, limit: ROWS });
  const rows = a.rows.slice(0, ROWS).map((r): EmbedRow => ({ key: r.key, title: r.title, url: itemLink(ctx, r.workspace, r.key), state: r.state, class: r.class }));
  const more = a.total - rows.length;
  return { address: '', status: 'ok', kind: 'query', title: name ?? text, url, facts: [`${a.total.toLocaleString('en-US')} item${a.total === 1 ? '' : 's'}`], rows, ...(more > 0 ? { more } : {}) };
}

async function lineShown(ctx: AppContext, p: Principal, scope: string, part: string): Promise<Shown | undefined> {
  const { edition } = await standardRead(ctx, p, scope);
  const lines = linesNamed(edition?.body.lines ?? [], part);
  if (!edition || !lines.length) return undefined;
  const one = lines.length === 1 ? lines[0]! : undefined;
  return {
    address: '',
    status: 'ok',
    kind: 'line',
    ...(one ? { key: one.ref } : {}),
    title: one ? one.title : lines[0]!.topic ?? lines[0]!.area,
    url: standardLink(ctx, lines[0]!.workspace),
    facts: [`the standard of ${edition.manifest.name}, edition ${edition.version}`],
    html: `<ul>${lines.map((l) => `<li>${renderLine(lineText(l).slice(2))}</li>`).join('')}</ul>`,
  };
}

/** One embed as the reader may see it. `keptId` is the id the page kept beside the address, which finds a thing that moved. */
export async function readEmbed(ctx: AppContext, p: Principal, address: string, keptId?: string | null): Promise<EmbedAnswer> {
  const target = await targetOf(ctx.dbRead, p.orgId, address, keptId);
  if (!target) return { address, status: 'gone' };
  try {
    const shown =
      target.kind === 'set'
        ? await setShown(ctx, p, target.query, undefined, `${ctx.config.PUBLIC_URL}${WORK_LIST}&query=${encodeURIComponent(target.query)}`)
        : target.kind === 'query'
          ? await setShown(ctx, p, `saved: ${target.slug}`, (await savedQuery(ctx, p, target.slug)).name, savedLink(ctx, target.slug))
          : target.kind === 'line'
            ? await lineShown(ctx, p, target.scope, target.part)
            : target.thing.kind === 'item'
              ? await itemShown(ctx, p, target.thing.id)
              : target.thing.kind === 'record'
                ? await recordShown(ctx, p, `adr:${target.thing.id}`)
                : target.thing.kind === 'box'
                  ? await boxShown(ctx, p, target.thing)
                  : await documentPart(ctx, p, target.thing);
    if (shown === 'drawing') return { address, status: 'drawing' };
    return shown ? { ...shown, address } : { address, status: 'gone' };
  } catch (err) {
    // A reader who may not open it learns that and no more: never its name, never whether it stands.
    if (err instanceof HttpError && [401, 403, 404, 410].includes(err.status)) return { address, status: 'closed' };
    if (err instanceof HttpError && err.status < 500) return { address, status: 'gone' };
    throw err;
  }
}
