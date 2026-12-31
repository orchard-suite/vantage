/**
 * The hub page each kind of thing opens at, and the one resolver that
 * turns a key into it (VAN-0005). Every answer that names a thing links it
 * through here, so a document, a record, and an item link the same way
 * from find, outline, and a save; every page, picture, and copy links the
 * keys in its words through `linksFor`. Records are read through the one
 * resolver (VAN-3045), so a number a record held before it moved still links.
 */
import { KEY_SHAPE } from '../tracking/keys.ts';
import { shared } from '../shared/held.ts';
import { parseDecisionRef, splitKeys, TERM_KEY, type KeyLink, type KeyLinks } from '@vantage/model';
import { parse as parseYaml } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { thingHref, type ThingRef } from '../tracking/thing-ref.ts';
import { reachOf, publicWhere, visibleWhere } from '../tracking/access.ts';
import { refOf } from '../decisions/repo.ts';
import { resolveRecords } from '../identity/records.ts';
import { termsNamed, termTitle, visibleTerms, type TermWorkspace } from '../glossary/reach.ts';
import { workspaceById } from '../workspace-by-id.ts';

const at = (ctx: Pick<AppContext, 'config'>, ...parts: string[]): string => `${ctx.config.PUBLIC_URL}/w/${parts.map(encodeURIComponent).join('/')}`;

export const documentLink = (ctx: Pick<AppContext, 'config'>, workspace: string, document: string): string => at(ctx, workspace, document);

/** A page opens on the doc view that shows it; one no view shows opens its document. */
export function pageLink(ctx: Pick<AppContext, 'config'>, workspace: string, document: string, yaml: string, path: string): string {
  let views: unknown;
  try {
    views = (parseYaml(yaml) as { views?: unknown } | null)?.views;
  } catch {
    views = undefined;
  }
  const view = Array.isArray(views) ? (views as { id?: unknown; file?: unknown }[]).find((v) => v?.file === path && typeof v.id === 'string')?.id : undefined;
  return `${documentLink(ctx, workspace, document)}${typeof view === 'string' ? `#${encodeURIComponent(view)}` : ''}`;
}

export const recordLink = (ctx: Pick<AppContext, 'config'>, workspace: string, ref: string): string => at(ctx, workspace, 'decisions', ref);

/** A workspace's standard: the lines that bind its scope, edition by edition. */
export const standardLink = (ctx: Pick<AppContext, 'config'>, workspace: string): string => at(ctx, workspace, 'standard');

export const itemLink = (ctx: Pick<AppContext, 'config'>, workspace: string, key: string): string => at(ctx, workspace, 'work', key);

/** The page of a thing in the catalog: its facts, its history, and every item about it. */
export const thingLink = (ctx: Pick<AppContext, 'config'>, thing: ThingRef): string => `${ctx.config.PUBLIC_URL}${thingHref(thing)}`;

/** A kind's board: its items in the Work tab of the workspace that holds it. */
export const boardLink = (ctx: Pick<AppContext, 'config'>, workspace: string, kind: string): string => `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(workspace)}?tab=work&kind=${encodeURIComponent(kind.slice(kind.indexOf('/') + 1))}`;

/** The slug of a workspace by its id, for a thing that knows only the id. */
export async function workspaceSlug(ctx: AppContext, id: string): Promise<string> {
  return (await workspaceById(ctx.db, id))?.slug ?? '';
}

/** A thing a key names, for its reader. */
export interface ThingLink extends KeyLink {
  readonly kind: 'item' | 'record' | 'term';
  readonly title: string;
}

/** What each key resolved to; a key that is not in it stays plain. */
export type Links = ReadonlyMap<string, ThingLink> & KeyLinks;

/** Who the links are for: a reader, who sees only what they may open, or a copy that leaves the hub, which links whatever the organization holds and lets the hub check each reader at the door. */
export type LinkReader = Principal | { readonly orgId: string; readonly copy: true };

const isCopy = (r: LinkReader): r is { readonly orgId: string; readonly copy: true } => 'copy' in r;

export const NO_LINKS: Links = new Map();

/**
 * Each key that names a thing the reader may open, to its page on the hub.
 * Only the org's kinds and registries are matched, so text that only looks
 * like a key never links; an item's key wins over a record's. `home` is the
 * registry a record's local citation (ADR-2001) means. A term's key
 * (`term:cost-plus`, VAN-3099) links the nearest term that answers to it
 * from the workspace `at` names (its id), with its definition as the
 * title; with no workspace, the widest scope's. A discarded item's key
 * (VAN-3109) still resolves, as its pointer: `discarded, see SW-9`, opening
 * the item that replaced it, or its own one line when none did.
 */
export async function linksFor(ctx: AppContext, reader: LinkReader, keys: Iterable<string>, home?: string, at?: string): Promise<Links> {
  const wanted = [...new Set(keys)];
  const out = new Map<string, ThingLink>();
  if (!wanted.length) return out;
  const orgId = reader.orgId;
  const terms = wanted.filter((k) => k.startsWith(TERM_KEY));
  if (terms.length) {
    const from = at ? (await ctx.dbRead.query<TermWorkspace>('select id, slug, scope, program from workspaces where org_id = $1 and id = $2', [orgId, at]))[0] : undefined;
    const seen = await visibleTerms(ctx, reader, from);
    for (const k of terms) {
      const t = termsNamed(seen, k.slice(TERM_KEY.length))[0];
      if (t) out.set(k, { kind: 'term', url: t.url, title: termTitle(t) });
    }
  }
  // A key names an item only when the item keys hold it, so the keys are looked up as they are, beside the registries.
  // The items those keys name are read in the same statement, a key once held among them (VAN-3144).
  const typed = new Map(wanted.filter((k) => !k.startsWith(TERM_KEY) && KEY_SHAPE.test(k.trim())).map((k) => [k.trim().toUpperCase(), k]));
  const prefixes = (): Promise<ReadonlySet<string>> => shared(ctx.dbRead, orgId, ['settings'], 'registry prefixes', async () => new Set((await ctx.dbRead.query<{ prefix: string }>('select prefix from decision_registries where org_id = $1', [orgId])).map((r) => r.prefix)));
  const itemKeys = async (): Promise<void> => {
    if (!typed.size) return;
    const reach = isCopy(reader) ? undefined : await reachOf(ctx, reader);
    // Only what the reader may see; a copy that leaves the hub links whatever the organization holds.
    const seen = (params: unknown[]): string => {
      if (!reach) return '';
      const v = visibleWhere(reach, params.length + 1);
      params.push(...v.params);
      // The title of a request is on its public view, so whoever reads that has it here.
      const open = publicWhere(reach, params.length + 1, true);
      params.push(...open.params);
      return ` and (${v.sql} or ${open.sql})`;
    };
    // A key typed in text names its item for good (VAN-3144): one the item held once links to it, and the hover says its key now.
    const params: unknown[] = [orgId, [...typed.keys()]];
    const where = seen(params);
    // A discarded item stays citable (VAN-3109): its key reads as its pointer and opens the item that replaced it.
    const found = await ctx.dbRead.query<{ asked: string; key: string; title: string; slug: string; to: string | null; gone: boolean }>(
      `select k.key as asked, i.key, i.title, w.slug, i.discarded ->> 'to' as to, i.discarded is not null as gone
         from item_keys k join item_rows i on i.id = k.item_id join workspaces w on w.id = i.workspace_id where k.org_id = $1 and k.key = any($2::text[])${where}`,
      params,
    );
    // Each row under the key as it was typed.
    const rows = found.map((r) => ({ ...r, typed: typed.get(r.asked)! }));
    const live = rows.filter((r) => !r.gone);
    for (const r of live) out.set(r.typed, { kind: 'item', url: itemLink(ctx, r.slug, r.key), title: r.typed === r.key ? r.title : `${r.key} ${r.title}` });
    const tos = [...new Set(rows.flatMap((r) => (r.gone && r.to ? [r.to] : [])))];
    const to = new Map<string, { key: string; slug: string }>();
    if (tos.length) {
      const toParams: unknown[] = [orgId, tos];
      const toWhere = seen(toParams);
      const found = await ctx.dbRead.query<{ id: string; key: string; slug: string }>(`select i.id, i.key, w.slug from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[])${toWhere}`, toParams);
      for (const r of found) to.set(r.id, r);
    }
    for (const r of rows.filter((x) => x.gone)) {
      const next = r.to ? to.get(r.to) : undefined;
      const aside = `discarded${next ? `, see ${next.key}` : ''}`;
      out.set(r.typed, { kind: 'item', url: next ? itemLink(ctx, next.slug, next.key) : itemLink(ctx, r.slug, r.key), title: aside, aside });
    }
  };
  // Waited on together: a read left unheard while another is waited on ends the process when it fails.
  const [regSet] = await Promise.all([prefixes(), itemKeys()]);
  const records = wanted.filter((k) => {
    if (out.has(k)) return false;
    const ref = parseDecisionRef(k);
    return ref !== undefined && (ref.kind !== 'qualified' || regSet.has(ref.prefix)) && (ref.kind !== 'local' || home !== undefined);
  });
  if (records.length) {
    const found = await resolveRecords(ctx.db, orgId, records, home);
    const open = isCopy(reader) ? undefined : new Map((await accessibleWorkspaces(ctx.db, reader)).map((w) => [w.id, w.slug]));
    const ids = [...new Set([...found.values()].map((f) => f.row.workspace_id))];
    const slugs = open ?? new Map((await ctx.dbRead.query<{ id: string; slug: string }>('select id, slug from workspaces where id = any($1::text[])', [ids])).map((w) => [w.id, w.slug]));
    for (const [text, f] of found) {
      const slug = slugs.get(f.row.workspace_id);
      if (slug) out.set(text, { kind: 'record', url: recordLink(ctx, slug, refOf(f.row)), title: f.row.title });
    }
  }
  return out;
}

export { linkEveryKey, linkKeys, noteOf, titledLink, titleKeys, unlinkKeys } from './key-links.ts';
