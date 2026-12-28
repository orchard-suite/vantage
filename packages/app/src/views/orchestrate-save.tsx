/**
 * Saving a view (VAN-3180, VAN-3211): its name, the order it gives its
 * work in, the most a plan takes of it at once, and whether it is shown in
 * Plans. The order and the most are part of the view's query, so an agent
 * reads the same view.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MOST_PLANNED, orderIn, VIEW_ORDERS, withOrder } from '../../../hub/src/web/orchestrate-filter.ts';
import type { SavedView } from '../../../hub/src/web/orchestrate-page-model.ts';
import { send } from '../lib/api.ts';
import { useOz } from './orchestrate-kit.tsx';

/** Writes a view as it is now; one shared in a space stays shared there. An empty query removes it. */
export async function saveView(v: Pick<SavedView, 'slug' | 'name' | 'query' | 'space'> & { readonly plans?: boolean }): Promise<void> {
  await send('PUT', `/api/v1/queries/${encodeURIComponent(v.slug)}`, { name: v.name, query: v.query, plans: v.plans === true, ...(v.space ? { space: v.space } : {}) });
}

/** A view's address from its name, unlike any the reader has. */
function slugOf(name: string, taken: readonly string[]): string {
  const stem = name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'view';
  let slug = stem;
  for (let i = 2; taken.includes(slug); i++) slug = `${stem}-${i}`;
  return slug;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The form that saves the filter in force as a view, or changes one: `of` is the view it changes. */
export function SaveForm({ of, close }: { readonly of?: SavedView | undefined; readonly close: () => void }) {
  const { p, v, go, run } = useOz();
  const was = orderIn(of?.query ?? v.query);
  // On a phone it opens under a long list of views, so it comes into sight whole.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const at = requestAnimationFrame(() => form.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(at);
  }, []);
  const [name, setName] = useState(of?.name ?? '');
  const [sort, setSort] = useState(was.sort ?? VIEW_ORDERS[0]!.sort);
  const [most, setMost] = useState(was.limit ? String(was.limit) : '');
  const [plans, setPlans] = useState(of?.plans === true);
  const orders = VIEW_ORDERS.some((o) => o.sort === sort) || !was.word ? VIEW_ORDERS : [{ sort: was.sort!, word: was.word }, ...VIEW_ORDERS];
  const save = (e: FormEvent): void => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    void run('Saving the view', async () => {
      const slug = of?.slug ?? slugOf(title, p.saved.map((s) => s.slug));
      await saveView({ slug, name: title, query: withOrder(v.query, sort, most ? Number(most) : undefined), plans, ...(of?.space ? { space: of.space } : {}) });
      close();
      go({ view: slug, query: undefined });
    });
  };
  return (
    <form className="save" ref={form} onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <b>{of ? 'Change this view' : 'Save this view'}</b>
      <label>
        Name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="two">
        <label>
          Order
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {orders.map((o) => (
              <option key={o.sort} value={o.sort}>
                {cap(o.word)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Take at most
          <input type="number" min={1} max={MOST_PLANNED} step={1} value={most} placeholder={String(MOST_PLANNED)} onChange={(e) => setMost(e.target.value)} />
        </label>
      </div>
      <label className="tk">
        <button type="button" className={`ck${plans ? ' on' : ''}`} role="checkbox" aria-checked={plans} aria-label="Show it in Plans" onClick={() => setPlans(!plans)} />
        <span>
          Show it in Plans<small>So you can plan a batch from there</small>
        </span>
      </label>
      <div>
        <button type="submit" className="btn p s" disabled={!name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}
