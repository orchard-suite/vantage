/**
 * A saved view, written (VAN-3180, VAN-3211): its name, its query, and
 * whether it is shown in Plans. Its form is worklist/save.tsx.
 */
import type { SavedView } from '../../../hub/src/web/orchestrate-page-model.ts';
import { send } from '../lib/api.ts';

/** Writes a view as it is now; one shared in a space stays shared there. An empty query removes it. */
export async function saveView(v: Pick<SavedView, 'slug' | 'name' | 'query' | 'space'> & { readonly plans?: boolean }): Promise<void> {
  await send('PUT', `/api/v1/queries/${encodeURIComponent(v.slug)}`, { name: v.name, query: v.query, plans: v.plans === true, ...(v.space ? { space: v.space } : {}) });
}

/** A view's address from its name, unlike any the reader has. */
export function slugOf(name: string, taken: readonly string[]): string {
  const stem = name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'view';
  let slug = stem;
  for (let i = 2; taken.includes(slug); i++) slug = `${stem}-${i}`;
  return slug;
}
