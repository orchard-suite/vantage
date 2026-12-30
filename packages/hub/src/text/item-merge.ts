/**
 * A rewrite of an item made from an older version (VAN-3066): the item as
 * it was then comes from folding its events up to that position, and only
 * what the writer changed since is applied, field by field, label by
 * label, and line by line in the body. Where the writer and someone since
 * changed the same field, or the same lines, nothing is saved.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { mergeText } from '../documents/merge.ts';
import type { Found } from '../tracking/access.ts';
import { bodyOf, cardOf } from '../tracking/read.ts';
import { replay, type LabelValue } from '../tracking/state.ts';
import { logOf } from '../tracking/store.ts';
import { itemText, parseItemText, type ItemFields } from './item-text.ts';
import { itemLink, workspaceSlug } from './links.ts';

/** The item's text as it was at a version: its state folded from the events up to that position. */
export async function itemTextAt(ctx: AppContext, p: Principal, f: Found, version: string): Promise<string> {
  const position = Number(version);
  if (!Number.isInteger(position)) throw badRequest(`${version} is not a version of ${f.item.key}; an item's version is the position its card names`);
  const then = replay((await logOf(ctx.db, f.item.id)).filter((e) => e.position <= position), f.item.orgId);
  if (!then) throw badRequest(`${version} is not a version of ${f.item.key}`);
  const card = await cardOf(ctx, p, { ...f, item: then });
  return itemText(card, await bodyOf(ctx, then), itemLink(ctx, await workspaceSlug(ctx, then.workspaceId), then.key));
}

export type ItemMerge = { readonly ok: true; readonly fields: ItemFields } | { readonly ok: false; readonly conflicts: readonly string[]; readonly preview?: string };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** One value three ways: the writer's when only they changed it, the item's when only it changed, a conflict when both changed it apart. */
function pick<T>(base: T, current: T, next: T): { value: T } | undefined {
  if (same(next, base)) return { value: current };
  if (same(current, base) || same(current, next)) return { value: next };
  return undefined;
}

/** What the writer changed since `base`, laid over the item as it is now. */
export function mergeItem(base: ItemFields, current: ItemFields, next: ItemFields): ItemMerge {
  const conflicts: string[] = [];
  const one = <K extends 'title' | 'tags' | 'shares' | 'parent' | 'plan' | 'owner' | 'scope' | 'private'>(k: K): ItemFields[K] => {
    const r = pick(base[k], current[k], next[k]);
    if (!r) conflicts.push(k);
    return r ? r.value : current[k];
  };
  const title = one('title');
  const parent = one('parent');
  const plan = one('plan');
  const tags = one('tags');
  const shares = one('shares');
  const owner = one('owner');
  const scope = one('scope');
  const kept = one('private');
  const labels: Record<string, LabelValue> = {};
  for (const k of new Set([...Object.keys(base.labels), ...Object.keys(current.labels), ...Object.keys(next.labels)])) {
    const r = pick(base.labels[k], current.labels[k], next.labels[k]);
    if (!r) conflicts.push(`labels.${k}`);
    const v = r ? r.value : current.labels[k];
    if (v !== undefined) labels[k] = v;
  }
  const body = mergeText(base.body, current.body, next.body);
  if (!body.ok) return { ok: false, conflicts: [...conflicts, 'body'], preview: body.preview };
  if (conflicts.length) return { ok: false, conflicts };
  return { ok: true, fields: { title, tags, shares, parent, plan, owner, scope, ...(kept !== undefined ? { private: kept } : {}), labels, body: body.text, fixed: next.fixed } };
}

/** The merge of a rewrite read at `version` with the item as it is now. */
export async function mergeRewrite(ctx: AppContext, p: Principal, f: Found, version: string, current: string, text: string): Promise<{ readonly read: string; readonly merge: ItemMerge }> {
  const read = await itemTextAt(ctx, p, f, version);
  return { read, merge: mergeItem(parseItemText(read), parseItemText(current), parseItemText(text)) };
}
