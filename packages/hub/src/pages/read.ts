/**
 * A page's keeping as its reader sees it (VAN-3047): who keeps it, when a
 * person last read it whole, and whether it is fresh or each reason it is
 * not. The reasons are the row's, as the last change left them; the one
 * the clock makes, a window that ran out, is read from its day. A reason
 * about a thing the reader may not open says that something it names
 * changed, never what became of it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { personLabels } from '../auth/people.ts';
import { ownSpace } from '../areas/area.ts';
import { maybe, type Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { isLead } from '../leads.ts';
import { linksFor } from '../text/links.ts';
import { OWNER, STALE_NOW, WINDOW_DAYS, type KeepRow, type Reason } from './kept.ts';

/** A reason as a reader sees it. */
export interface ShownReason {
  readonly kind: Reason['kind'] | 'window';
  /** One plain sentence with no date in it. */
  readonly line: string;
  readonly at: string;
  /** The thing it is about, where the reader may open it. */
  readonly url?: string;
  readonly commits?: Reason['commits'];
}

export interface PageState {
  /** Who keeps it; `me` when that is the caller. */
  readonly keeper: { readonly id: string; readonly label: string; readonly me?: true } | null;
  readonly agents: boolean;
  /** Days a read holds; 0 for good. */
  readonly window: number;
  readonly confirmed: { readonly at: string; readonly by: string } | null;
  /** When the window ends. */
  readonly due: string | null;
  readonly fresh: boolean;
  /** Oldest first. */
  readonly reasons: readonly ShownReason[];
  /** The open item its staleness filed, for a reader of that item's space. */
  readonly item: { readonly key: string; readonly url: string } | null;
  /** Whether the caller may confirm it: a person who may write it. */
  readonly mayConfirm: boolean;
  /** Whether the caller may say who keeps it and how. */
  readonly mayKeep: boolean;
}

export interface PagePlace {
  readonly workspace: AccessibleWorkspace;
  readonly document: { readonly id: string; readonly org_id: string; readonly created_by?: string | null };
}

export const STALE_PAGE = 'stale-page';

/** What an item came to, in plain words. */
const CAME_TO: Readonly<Record<string, string>> = { done: 'was finished', parked: 'was dropped', discarded: 'was discarded' };

/** One reason in one sentence. */
export function reasonLine(r: Pick<Reason, 'kind' | 'what' | 'now' | 'commits'>): string {
  if (r.kind === 'code') return `The code under ${r.what} changed${r.commits?.length ? ` (${r.commits.map((c) => c.sha.slice(0, 7)).join(', ')})` : ''}`;
  if (r.kind === 'record') return `${r.what} was superseded${r.now ? ` by ${r.now}` : ''}`;
  if (r.kind === 'item') return `${r.what} ${CAME_TO[r.now ?? ''] ?? 'ended'}`;
  return `${r.what}, which it shows, is gone`;
}

/** The person who keeps a page now, or null when everyone who could has left. */
export async function keeperOf(db: Db, documentId: string): Promise<string | null> {
  return (await maybe<{ owner: string | null }>(db, `select ${OWNER} as owner from page_keep k join documents d on d.id = k.document_id join workspaces w on w.id = d.workspace_id where k.document_id = $1`, [documentId]))?.owner ?? null;
}

/** The open item a page's staleness filed. */
export const openPageItem = (db: Db, orgId: string, documentId: string): Promise<{ id: string; key: string } | undefined> =>
  maybe(db, "select i.id, i.key from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'insight' and i.class in ('not-started', 'in-progress') and i.labels ->> 'detector' = $2 and i.labels ->> 'subject' = $3 limit 1", [orgId, STALE_PAGE, `x/${documentId}`]);

/** Why each page is out of date, as one reader may hear it: every reason of a page, oldest first, and none for a fresh one. */
export async function shownReasons(ctx: AppContext, p: Principal, rows: readonly Pick<KeepRow, 'document_id' | 'reasons' | 'due_at' | 'confirmed_at'>[], now = new Date()): Promise<Map<string, ShownReason[]>> {
  const named = rows.flatMap((k) => k.reasons.filter((r) => r.kind === 'record' || r.kind === 'item').flatMap((r) => (r.kind === 'record' && r.now ? [r.what, r.now] : [r.what])));
  const links = await linksFor(ctx, p, named);
  const say = (r: Reason): ShownReason => {
    if (r.kind !== 'record' && r.kind !== 'item') return { kind: r.kind, line: reasonLine(r), at: r.at, ...(r.commits ? { commits: r.commits } : {}) };
    const link = links.get(r.what);
    if (!link) return { kind: r.kind, line: 'Something it names in a space you cannot open changed', at: r.at };
    // The record that took its place is named only to a reader who may open it.
    const { now: next, ...rest } = r;
    return { kind: r.kind, line: reasonLine(r.kind === 'record' && next && !links.has(next) ? rest : r), at: r.at, url: link.url };
  };
  return new Map(
    rows.map((k) => {
      const shown = k.reasons.map(say);
      if (k.due_at !== null && k.due_at <= now) shown.push({ kind: 'window', line: k.confirmed_at ? `Nobody has confirmed it since ${dayOf(k.confirmed_at)}` : 'Nobody has confirmed it yet', at: k.due_at.toISOString() });
      return [k.document_id, shown];
    }),
  );
}

/** The documents among these addresses (`<space>/<document>`) that are out of date, each with why: what a search marks its hits with. The caller has already found them all, so no name here is news to them. */
export async function staleAmong(ctx: AppContext, p: Principal, addresses: readonly string[]): Promise<Map<string, ShownReason[]>> {
  const asked = [...new Set(addresses)];
  if (!asked.length) return new Map();
  const rows = await ctx.dbRead.query<KeepRow & { at: string }>(
    `select k.document_id, k.reasons, k.due_at, k.confirmed_at, w.slug || '/' || d.slug as at from page_keep k join documents d on d.id = k.document_id join workspaces w on w.id = d.workspace_id
      where k.org_id = $1 and w.slug || '/' || d.slug = any($2::text[]) and ${STALE_NOW}`,
    [p.orgId, asked],
  );
  const why = rows.length ? await shownReasons(ctx, p, rows) : new Map<string, ShownReason[]>();
  return new Map(rows.flatMap((r) => (why.get(r.document_id)?.length ? [[r.at, why.get(r.document_id)!] as const] : [])));
}

/** Why a page is out of date in a few words, for a list: its first reason, and how many more. */
export const staleWords = (reasons: readonly ShownReason[], address: string): string => `out of date: ${reasons[0]!.line}${reasons.length > 1 ? `, and ${reasons.length - 1} more (${address}/stale)` : ''}`;

/** A page's keeping, for one reader; undefined for a document that holds no page. */
export async function pageState(ctx: AppContext, p: Principal, at: PagePlace, now = new Date()): Promise<PageState | undefined> {
  const k = await maybe<KeepRow & { owner: string | null }>(ctx.db, `select k.*, ${OWNER} as owner from page_keep k join documents d on d.id = k.document_id join workspaces w on w.id = d.workspace_id where k.document_id = $1`, [at.document.id]);
  if (!k) return undefined;
  const item = await openPageItem(ctx.db, p.orgId, at.document.id);
  const [links, labels, reasons] = await Promise.all([linksFor(ctx, p, item ? [item.key] : [], undefined, at.workspace.id), personLabels(ctx.db, [k.owner, k.confirmed_by]), shownReasons(ctx, p, [k], now)]);
  const shown = reasons.get(k.document_id)!;
  const writes = at.workspace.role === 'author';
  const itemLink = item && links.get(item.key);
  return {
    keeper: k.owner ? { id: k.owner, label: labels.get(k.owner) ?? 'someone', ...(k.owner === p.userId && !isAgent(p) ? { me: true as const } : {}) } : null,
    agents: k.agents,
    window: k.window_days ?? (ownSpace(at.workspace) ? 0 : WINDOW_DAYS),
    confirmed: k.confirmed_at ? { at: k.confirmed_at.toISOString(), by: (k.confirmed_by && labels.get(k.confirmed_by)) || 'someone who left' } : null,
    due: k.due_at?.toISOString() ?? null,
    fresh: !shown.length,
    reasons: shown,
    item: itemLink ? { key: item.key, url: itemLink.url } : null,
    mayConfirm: writes && !isAgent(p),
    mayKeep: writes && (k.owner === null || k.owner === p.userId || (await isLead(ctx.db, p, at.workspace))),
  };
}

/** The same as text, for the top of `<space>/<document>/stale`. */
export function pageStateText(address: string, s: PageState): string {
  const kept = `Kept by ${s.keeper?.label ?? 'nobody'}${s.agents ? ', whose agents may propose its changes' : ''}. ${s.confirmed ? `${s.confirmed.by} last confirmed it on ${dayOf(s.confirmed.at)}` : 'Nobody has confirmed it yet'}${s.window ? `; a confirmation holds ${s.window} days` : ', and it has no window'}.`;
  const why = s.reasons.map((r) => `- ${r.line}, ${dayOf(r.at)}${r.url ? ` (${r.url})` : ''}`);
  return [
    s.fresh ? `# ${address} is fresh` : `# ${address} is out of date`,
    '',
    kept,
    ...(why.length ? ['', 'Why:', '', ...why] : []),
    ...(s.item ? ['', `Its item: ${s.item.key}. An agent answers it with a proposal whose change is { do: page, page: ${address}, edits: [...] } (guide#keeping-a-page).`] : []),
    '',
    `Change who keeps it, whether their agents may propose, or the window with vantage_patch { address: ${address}/stale, op: set, path: owner | agents | window, value }. A person confirms it on the page.`,
  ].join('\n');
}
