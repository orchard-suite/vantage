/**
 * Styles in the hub (VAN-3034). A style is a document with a `style:` block.
 * The authors of its workspace are its stewards: an admin makes a designer
 * an author there once, and from then on the stewards draft the style as any
 * document is drafted and publish it in editions. A deck names a style by its
 * document's address, `workspace/document`, and draws in its newest edition,
 * or the one it pins with `@N`. A deck that names none takes the default its
 * workspace's scope carries in its profile, the nearest one up the tree.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { loadStored, type ImportMap } from './model.ts';
import { checkDocument } from './check.ts';
import { editionAt, editionVersion, publishEdition, type Edition } from './editions.ts';
import type { Attachment } from './assets.ts';
import { readAttachments } from './assets.ts';
import { resolveStyle, type StyleLogo } from '@vantage/render';
import { styleSource, type ShippedStyle } from '../render/resources.ts';
import { listScopes, workspaceScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';

/** Publishes a style's head as its next edition. */
export const publishStyle = (ctx: AppContext, p: Principal, ref: string, note: string): Promise<Edition> => publishEdition(ctx, p, 'style', ref, note);

/** The style a deck names, at the edition it pins or the newest one; undefined when there is no such style or it was never published. */
async function shipped(ctx: AppContext, orgId: string, ref: string): Promise<ShippedStyle | undefined> {
  const at = await editionVersion(ctx, orgId, ref);
  return at && { yaml: at.version.yaml, files: await readAttachments(ctx, orgId, at.version.attachments), edition: at.edition };
}

/** Each logo read lately, with the edition of every style it was resolved from. */
const logos = new Map<string, { readonly from: Readonly<Record<string, number>>; readonly logo: StyleLogo | undefined }>();
const LOGOS_MAX = 40;

/** The logo of the style named, else of the one a space wears, else of the organization's own, with a key that moves when it may have. Its files are read again only when a style it comes from is published. */
export async function logoFor(ctx: AppContext, orgId: string, workspaceSlug: string | undefined, named?: string): Promise<{ readonly logo: StyleLogo; readonly key: string } | undefined> {
  const ref = named ?? (workspaceSlug === undefined ? undefined : await defaultStyle(ctx, orgId, workspaceSlug)) ?? (await organizationStyle(ctx, orgId));
  if (ref === undefined) return undefined;
  const at = `${orgId}|${ref}`;
  let held = logos.get(at);
  const now = held ? await Promise.all(Object.keys(held.from).map(async (x) => (await editionAt(ctx, orgId, x))?.edition)) : [];
  if (!held || Object.values(held.from).some((edition, i) => now[i] !== edition)) {
    const styles = await shipStyles(ctx, orgId, [ref]);
    held = { from: Object.fromEntries(Object.entries(styles).map(([x, s]) => [x, s.edition])), logo: resolveStyle(ref, styleSource({ files: {}, icons: {}, key: '', styles })).style?.logo };
    if (logos.size >= LOGOS_MAX) logos.delete(logos.keys().next().value!);
    // A style never published is asked for again each time.
    if (Object.keys(styles).length) logos.set(at, held);
  }
  return held.logo && { logo: held.logo, key: Object.entries(held.from).map(([x, edition]) => `${x}@${edition}`).join(',') };
}

/** The style refs a document's decks name: each deck view's `style:` value. */
function namedStyles(yaml: string): string[] {
  const model = loadStored(yaml).model;
  return [...new Set((model?.views ?? []).flatMap((v) => (v.kind === 'deck' && v.style !== undefined && v.style !== 'none' ? [v.style] : [])))];
}

/** The default style of a workspace: the `style` its scope's profile carries, or the nearest scope's above it. */
export async function defaultStyle(ctx: AppContext, orgId: string, workspaceSlug: string): Promise<string | undefined> {
  const owners = await workspaceScopes(ctx.db, orgId);
  let id = owners.get(workspaceSlug);
  if (id === undefined) return undefined;
  const setting = await scopeSetting(ctx.db, orgId);
  const scopes = new Map((await listScopes(ctx.db, orgId, setting.source)).map((s) => [s.id, s]));
  const seen = new Set<string>();
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const s = scopes.get(id);
    if (s?.profile['style']) return s.profile['style'];
    id = s?.parent;
  }
  return undefined;
}

/** The organization's own style: the one its top scope's profile carries. */
async function organizationStyle(ctx: AppContext, orgId: string): Promise<string | undefined> {
  const setting = await scopeSetting(ctx.db, orgId);
  return (await listScopes(ctx.db, orgId, setting.source)).find((s) => !s.parent && s.profile['style'])?.profile['style'];
}

/** The styles named, each at its edition, with the styles they extend. */
export async function shipStyles(ctx: AppContext, orgId: string, refs: readonly string[]): Promise<Record<string, ShippedStyle>> {
  const wanted = [...refs];
  const styles: Record<string, ShippedStyle> = {};
  for (let i = 0; i < wanted.length; i++) {
    const ref = wanted[i]!;
    if (styles[ref]) continue;
    const s = await shipped(ctx, orgId, ref);
    if (!s) continue;
    styles[ref] = s;
    const base = loadStored(s.yaml).model?.style?.extends;
    if (base !== undefined && !wanted.includes(base)) wanted.push(base);
  }
  return styles;
}

/** Every style a render of this document may draw its decks in, each at its edition, with the styles they extend; and the workspace's default. */
export async function stylesFor(ctx: AppContext, orgId: string, workspaceSlug: string, yaml: string): Promise<{ styles: Record<string, ShippedStyle>; defaultStyle?: string; key: string }> {
  const fallback = namedStyles(yaml).length || /kind:\s*deck/.test(yaml) ? await defaultStyle(ctx, orgId, workspaceSlug) : undefined;
  const styles = await shipStyles(ctx, orgId, [...namedStyles(yaml), ...(fallback !== undefined ? [fallback] : [])]);
  const key = Object.entries(styles).map(([ref, s]) => `${ref}@${s.edition}`).sort().join(',');
  return { styles, ...(fallback !== undefined ? { defaultStyle: fallback } : {}), key };
}

/** The most decks a publish rechecks; past it, the answer says how many more follow. */
export const RECHECK_MAX = 25;

/** A document whose decks follow a style: its head's text and files. */
export interface FollowingRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly ws: string;
  readonly slug: string;
  readonly yaml: string;
  readonly imports: ImportMap;
  readonly attachments: Attachment[];
}

/** The documents whose decks draw in a style's newest edition, by name or by their scope's default; a deck pinned to an edition does not follow. */
export async function followingDecks(ctx: AppContext, orgId: string, ref: string): Promise<FollowingRow[]> {
  const rows = await ctx.db.query<FollowingRow>(
    `select d.id, d.workspace_id, w.slug as ws, d.slug, v.yaml, v.imports, v.attachments from documents d
       join versions v on v.id = d.head_version_id join workspaces w on w.id = d.workspace_id
      where d.org_id = $1 and v.yaml like '%kind: deck%' order by w.slug, d.slug`,
    [orgId],
  );
  const following: FollowingRow[] = [];
  for (const r of rows) {
    const named = namedStyles(r.yaml);
    if (named.includes(ref) || (named.length === 0 && (await defaultStyle(ctx, orgId, r.ws)) === ref)) following.push(r);
  }
  return following;
}

/** The published styles of an organization, newest edition each, for a deck's style picker. */
export async function publishedStyles(ctx: AppContext, orgId: string): Promise<{ address: string; title: string; edition: number; note: string }[]> {
  const rows = await ctx.db.query<{ ws: string; slug: string; name: string; edition: number; note: string }>(
    `select distinct on (e.document_id) w.slug as ws, d.slug, d.name, e.edition, e.note from document_editions e
       join documents d on d.id = e.document_id and d.form = 'style' join workspaces w on w.id = d.workspace_id
      where e.org_id = $1 order by e.document_id, e.edition desc`,
    [orgId],
  );
  return rows.map((r) => ({ address: `${r.ws}/${r.slug}`, title: r.name, edition: Number(r.edition), note: r.note })).sort((a, b) => a.title.localeCompare(b.title));
}

/** The decks that draw in a style's newest edition, each with the slides that no longer fit it; a deck pinned to an edition does not follow. */
export async function styleImpact(ctx: AppContext, orgId: string, ref: string): Promise<{ decks: { address: string; problems: string[] }[]; more: number }> {
  const following = await followingDecks(ctx, orgId, ref);
  const decks: { address: string; problems: string[] }[] = [];
  for (const r of following.slice(0, RECHECK_MAX)) {
    const out = await checkDocument(ctx, { orgId, workspaceId: r.workspace_id, attachments: r.attachments }, { yaml: r.yaml, imports: r.imports });
    const problems = out.errors.filter((e) => /^(slide|deck|style)-/.test(e.code)).map((e) => e.message);
    decks.push({ address: `${r.ws}/${r.slug}`, problems });
  }
  return { decks, more: Math.max(0, following.length - RECHECK_MAX) };
}
