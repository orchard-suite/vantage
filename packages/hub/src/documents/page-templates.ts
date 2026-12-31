/**
 * Page templates in the hub (VAN-3046): the ones Vantage ships, and the
 * ones a space publishes to its scope in editions, as a style is. A space's
 * template reaches the space itself and every space whose owner is its
 * scope or sits under it, the nearest first; a space with no scope, a
 * person's own, and a restricted area keep theirs to themselves.
 */
import { SHIPPED_TEMPLATES, type TemplateText } from '@vantage/model';
import { docText, MapAssetSource, templateFrom, templateSections } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { accessibleWorkspaces, ownWorkspaces, protects, type AccessibleWorkspace } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import { listScopes, scopeNamed } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { readAttachments, type Attachment } from './assets.ts';
import { editionAddress, editionsOf } from './editions.ts';
import { headVersion, type DocumentRow } from './repo.ts';
import { loadStored, type ImportMap } from './model.ts';

/** A template a page may be made from, with the name the page gives it. */
export interface OfferedTemplate extends TemplateText {
  readonly ref: string;
  /** Each `##` section, and whether a page must have it. */
  readonly sections: readonly { readonly id: string; readonly heading: string; readonly required: boolean }[];
  /** The space that published it and the edition; none for one Vantage ships. */
  readonly from?: { readonly space: string; readonly name: string; readonly edition: number; readonly note: string };
}

const offer = (ref: string, t: TemplateText, from?: OfferedTemplate['from']): OfferedTemplate => ({ ...t, ref, sections: templateSections(t).map(({ says: _, ...s }) => s), ...(from ? { from } : {}) });

export const shippedTemplates = (): OfferedTemplate[] => Object.entries(SHIPPED_TEMPLATES).map(([ref, t]) => offer(ref, t));

interface PublishedRow {
  readonly slug: string;
  readonly name: string;
  readonly document: string;
  readonly scope: string | null;
  readonly kind: string;
  readonly area_of: string | null;
  readonly level: string | null;
  readonly workspace_id: string;
  readonly edition: number;
  readonly note: string;
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly attachments: Attachment[];
}

/** Published templates, each at its newest edition or at the one a name pins. */
async function published(ctx: AppContext, orgId: string, named?: readonly string[]): Promise<{ readonly ref: string; readonly row: PublishedRow; readonly text: TemplateText }[]> {
  const wanted = named?.flatMap((ref) => {
    const at = editionAddress(ref);
    return at ? [{ ref, ...at }] : [];
  });
  if (wanted && !wanted.length) return [];
  const rows = await ctx.db.query<PublishedRow>(
    `select w.id as workspace_id, w.slug, w.name, w.scope, w.kind, w.area_of, w.level, d.slug as document, e.edition, e.note, v.yaml, v.imports, v.attachments
       from document_editions e join documents d on d.id = e.document_id and d.form = 'pages'
       join workspaces w on w.id = d.workspace_id and w.disabled_at is null join versions v on v.id = e.version_id
      where e.org_id = $1 and ($2::text[] is null or w.slug || '/' || d.slug = any($2::text[])) order by d.id, e.edition desc`,
    [orgId, wanted ? wanted.map((x) => `${x.workspace}/${x.document}`) : null],
  );
  const at = (address: string, edition?: number): PublishedRow | undefined => rows.find((r) => `${r.slug}/${r.document}` === address && (edition === undefined || r.edition === edition));
  const picked = wanted ? wanted.flatMap((x) => {
    const row = at(`${x.workspace}/${x.document}`, x.edition);
    return row ? [{ ref: x.ref, row }] : [];
  }) : [...new Set(rows.map((r) => `${r.slug}/${r.document}`))].map((ref) => ({ ref, row: at(ref)! }));
  const out = await Promise.all(
    picked.map(async ({ ref, row }) => {
      const model = loadStored(row.yaml, row.imports).model;
      const files = new MapAssetSource(await readAttachments(ctx, orgId, row.attachments.filter((a) => /\.md$/i.test(a.path))));
      const text = model && templateFrom(model, (view) => docText(view, files));
      return text ? [{ ref, row, text }] : [];
    }),
  );
  return out.flat();
}

/** Whether a space's templates reach another space: it is the space itself, or its owner is the publisher's scope or sits under it. Answers how many steps up, the nearest first. */
async function reachOf(ctx: AppContext, orgId: string): Promise<(from: PublishedRow, to: { readonly id: string; readonly scope: string | null }) => number | undefined> {
  const setting = await scopeSetting(ctx.db, orgId);
  const parent = new Map((await listScopes(ctx.db, orgId, setting.source)).map((s) => [s.id, s.parent]));
  return (from, to) => {
    if (from.workspace_id === to.id) return 0;
    if (from.scope === null || from.kind === 'personal' || protects(from)) return undefined;
    const seen = new Set<string>();
    for (let id = to.scope ?? undefined, steps = 1; id !== undefined && !seen.has(id); id = parent.get(id), steps++) {
      if (id === from.scope) return steps;
      seen.add(id);
    }
    return undefined;
  };
}

export type Space = { readonly id: string; readonly scope: string | null };

/** The templates a page of these spaces may be made from: the shipped ones, then what spaces published to them, the nearest first. */
async function offered(ctx: AppContext, orgId: string, to: readonly Space[]): Promise<OfferedTemplate[]> {
  const rows = await published(ctx, orgId);
  if (!rows.length) return shippedTemplates();
  const reach = await reachOf(ctx, orgId);
  const near = rows.flatMap(({ ref, row, text }) => {
    const steps = to.map((s) => reach(row, s)).filter((n) => n !== undefined);
    return steps.length ? [{ steps: Math.min(...steps), t: offer(ref, text, { space: row.slug, name: row.name, edition: row.edition, note: row.note }) }] : [];
  });
  return [...near.sort((a, b) => a.steps - b.steps || a.t.title.localeCompare(b.t.title)).map((n) => n.t), ...shippedTemplates()];
}

/** The templates a new page of one space may start from. */
export const templatesIn = (ctx: AppContext, orgId: string, space: Space): Promise<OfferedTemplate[]> => offered(ctx, orgId, [space]);

/** Every template a person may use in some space they read. */
export async function templatesOf(ctx: AppContext, p: Principal): Promise<OfferedTemplate[]> {
  return offered(ctx, p.orgId, await ownWorkspaces(ctx.db, p));
}

/** One template a person may use, by the name a page gives it: a shipped one, or a space's own at its newest or a pinned edition. */
export async function templateNamed(ctx: AppContext, p: Principal, ref: string): Promise<OfferedTemplate | undefined> {
  if (Object.hasOwn(SHIPPED_TEMPLATES, ref)) return offer(ref, SHIPPED_TEMPLATES[ref]!);
  const [hit] = await published(ctx, p.orgId, [ref]);
  if (!hit) return undefined;
  const [reach, spaces] = await Promise.all([reachOf(ctx, p.orgId), accessibleWorkspaces(ctx.db, p)]);
  return spaces.some((s) => reach(hit.row, s) !== undefined) ? offer(ref, hit.text, { space: hit.row.slug, name: hit.row.name, edition: hit.row.edition, note: hit.row.note }) : undefined;
}

/** The spaces' templates a document's pages name, where each reaches its workspace: what the check compares the pages with. */
export async function templatesFor(ctx: AppContext, scope: { readonly orgId: string; readonly workspaceId: string }, yaml: string): Promise<Record<string, TemplateText>> {
  if (!/template:/.test(yaml)) return {};
  const refs = [...new Set((loadStored(yaml).model?.views ?? []).flatMap((v) => (v.kind === 'doc' && v.template?.includes('/') ? [v.template] : [])))];
  return refs.length ? spaceTemplates(ctx, scope.orgId, await spaceOf(ctx, scope), refs) : {};
}

/** A workspace as a template reaches it. */
export async function spaceOf(ctx: AppContext, scope: { readonly orgId: string; readonly workspaceId: string }): Promise<Space> {
  return (await ctx.db.query<Space>('select id, scope from workspaces where org_id = $1 and id = $2', [scope.orgId, scope.workspaceId]))[0] ?? { id: scope.workspaceId, scope: null };
}

/** The spaces' templates of these names that reach one space, by name. */
export async function spaceTemplates(ctx: AppContext, orgId: string, to: Space, refs: readonly string[]): Promise<Record<string, TemplateText>> {
  const rows = await published(ctx, orgId, refs);
  if (!rows.length) return {};
  const reach = await reachOf(ctx, orgId);
  return Object.fromEntries(rows.flatMap(({ ref, row, text }) => (reach(row, to) !== undefined ? [[ref, text] as const] : [])));
}

/** How a template a space keeps stands, for the line under its title. */
export interface TemplateStanding {
  readonly id: string;
  /** Its newest edition, when it was published. */
  readonly edition?: number;
  /** Its page changed since that edition. */
  readonly changed?: true;
  readonly mayPublish: boolean;
  /** Who may use it, in words. */
  readonly reach: string;
}

/** How a document that is a page template stands; undefined for a document that is none. */
export async function templateStanding(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, document: DocumentRow): Promise<TemplateStanding | undefined> {
  const head = await headVersion(ctx.db, document);
  if (!head || !/^template:/m.test(head.yaml)) return undefined;
  const [newest] = await editionsOf(ctx.db, document.id);
  const scope = ws.scope !== null && ws.kind !== 'personal' && !protects(ws) ? await scopeNamed(ctx.db, p.orgId, ws.scope) : undefined;
  return { id: document.id, ...(newest ? { edition: newest.edition, ...(newest.versionId !== head.id ? { changed: true as const } : {}) } : {}), mayPublish: ws.role === 'author', reach: scope ? `every space of ${scope.name}` : `pages of ${ws.name}` };
}
