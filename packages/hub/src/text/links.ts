/**
 * The hub page each kind of thing opens at, and the one resolver that
 * turns a key into it (VAN-0005). Every answer that names a thing links it
 * through here, so a document, a record, and an item link the same way
 * from find, outline, and a save; every page, picture, and copy links the
 * keys in its words through `linksFor`. Records are read through the one
 * resolver (VAN-3045), so a number a record held before it moved still links.
 */
import { itemsByKey } from '../tracking/keys.ts';
import { asideOf, keyPrefix, parseDecisionRef, splitKeys, TERM_KEY, type KeyLink, type KeyLinks } from '@vantage/model';
import { parse as parseYaml } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { refOf } from '../decisions/repo.ts';
import { resolveRecords } from '../identity/records.ts';
import { termsNamed, termTitle, visibleTerms, type TermWorkspace } from '../glossary/reach.ts';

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

/** A kind's board: its items in the Work tab of the workspace that holds it. */
export const boardLink = (ctx: Pick<AppContext, 'config'>, workspace: string, kind: string): string => `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(workspace)}?tab=work&kind=${encodeURIComponent(kind.slice(kind.indexOf('/') + 1))}`;

/** The slug of a workspace by its id, for a thing that knows only the id. */
export async function workspaceSlug(ctx: AppContext, id: string): Promise<string> {
  return (await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where id = $1', [id]))?.slug ?? '';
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
  const [kinds, registries] = await Promise.all([
    ctx.dbRead.query<{ address: string }>('select code as address from key_codes where org_id = $1', [orgId]),
    ctx.dbRead.query<{ prefix: string }>('select prefix from decision_registries where org_id = $1', [orgId]),
  ]);
  const kindSet = new Set(kinds.map((k) => k.address));
  const items = wanted.filter((k) => kindSet.has(keyPrefix(k)));
  if (items.length) {
    const reach = isCopy(reader) ? undefined : await reachOf(ctx, reader);
    // Only what the reader may see; a copy that leaves the hub links whatever the organization holds.
    const seen = (params: unknown[]): string => {
      if (!reach) return '';
      const v = visibleWhere(reach, params.length + 1);
      params.push(...v.params);
      return ` and ${v.sql}`;
    };
    // A key typed in text names its item for good (VAN-3144): one the item held once links to it, and the hover says its key now.
    const named = await itemsByKey(ctx.dbRead, orgId, items);
    const params: unknown[] = [orgId, [...new Set(named.values())]];
    const where = seen(params);
    // A discarded item stays citable (VAN-3109): its key reads as its pointer and opens the item that replaced it.
    const byId = new Map(
      (
        await ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; to: string | null; gone: boolean }>(
          `select i.id, i.key, i.title, w.slug, i.discarded ->> 'to' as to, i.discarded is not null as gone from item_rows i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[])${where}`,
          params,
        )
      ).map((r) => [r.id, r]),
    );
    // Each row under the key as it was typed.
    const rows = [...named].flatMap(([typed, id]) => (byId.has(id) ? [{ ...byId.get(id)!, typed }] : []));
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
  }
  const regSet = new Set(registries.map((r) => r.prefix));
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

/**
 * A thing named for a person as one ready link, `[KEY (Title)](url)`
 * (VAN-0005): an agent copies it whole at every mention, never builds it
 * from the key, title, and URL apart. Brackets in a title become
 * parentheses, so the link stays one link.
 */
export function titledLink(key: string, title: string, url: string): string {
  const t = title.trim().replace(/\[/g, '(').replace(/\]/g, ')');
  return `[${key}${t ? ` (${t})` : ''}](${url})`;
}

/**
 * What an answer writes after a key it links: the discarded item's pointer,
 * or the thing's title, so a person reads what a key names without opening
 * it (VAN-0005). A title the rest of the line already says is not repeated.
 * Brackets in a title become parentheses, so the link stays one link.
 */
export function noteOf(link: KeyLink, after = ''): string {
  if (link.aside) return asideOf(link, after);
  const title = link.title?.trim().replace(/\[/g, '(').replace(/\]/g, ')');
  if (!title || after.split('\n')[0]!.includes(title)) return '';
  return ` (${title})`;
}

/**
 * Plain answer text with the first mention of each key that resolved as
 * `[KEY (Title)](url)`, so an agent hands a person the link and its name as
 * it reads (VAN-0005). Code spans and existing links are left as they are;
 * `seen` carries the keys already linked earlier in the same answer, so no
 * URL repeats.
 */
export function linkKeys(text: string, links: KeyLinks, seen: Set<string> = new Set()): string {
  // Backtick spans, Markdown links, and bare addresses stay whole; the words between them are linked.
  return text
    .split(/(`[^`\n]*`|\[[^\]\n]*\]\([^)\s]*\)|https?:\/\/\S+)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      const pieces = splitKeys(part);
      return pieces
        .map((p, n) => {
          if ('text' in p) return p.text;
          const hit = links.get(p.key);
          if (!hit || seen.has(p.key)) return p.key;
          seen.add(p.key);
          const next = pieces[n + 1];
          return `[${p.key}${noteOf(hit, next && 'text' in next ? next.text : '')}](${hit.url})`;
        })
        .join('');
    })
    .join('');
}

/**
 * Plain words with the first mention of each key that resolved followed by
 * its title, `KEY (Title)`, for a line drawn as text where a link cannot go
 * (a question's why, a choice), so a person reads what a key names
 * (VAN-0005). A title the line already says is not repeated.
 */
export function titleKeys(text: string, links: KeyLinks): string {
  const seen = new Set<string>();
  const pieces = splitKeys(text);
  return pieces
    .map((p, n) => {
      if ('text' in p) return p.text;
      const hit = links.get(p.key);
      if (!hit || seen.has(p.key)) return p.key;
      seen.add(p.key);
      const next = pieces[n + 1];
      return `${p.key}${noteOf(hit, next && 'text' in next ? next.text : '')}`;
    })
    .join('');
}

/** A Markdown link back to the key it names, its title or aside dropped, so a text the hub linked compares with the text it holds. */
export function unlinkKeys(text: string): string {
  return text.replace(/\[([A-Z][A-Z0-9]{1,11}-\d{1,9})(?: \((?:[^()\]\n]|\([^()\]\n]*\))*\))?\]\(https?:\/\/[^)\s]+\)/g, '$1');
}
