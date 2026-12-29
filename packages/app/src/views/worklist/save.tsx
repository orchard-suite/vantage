/**
 * Saving a view of the work list (VAN-5073, VAN-3180): its name, who sees
 * it, and whether it is shown in Plans, to plan a batch from. The filter
 * is what it holds; how it is drawn goes with it as its reader's own. A
 * view shown in Plans says the order it gives its work in and the most a
 * plan takes at once, which are part of its query, so an agent reads the
 * same view.
 */
import { useState, type FormEvent } from 'react';
import { MOST_PLANNED, orderIn, VIEW_ORDERS, withOrder } from '../../../../hub/src/web/orchestrate-filter.ts';
import type { SavedView } from '../../../../hub/src/web/orchestrate-page-model.ts';
import { keptOf } from '../../../../hub/src/web/worklist-model.ts';
import { useOz } from '../orchestrate-kit.tsx';
import { cap } from '../orchestrate-model.ts';
import { saveView, slugOf } from '../orchestrate-save.ts';
import { viewChange } from '../orchestrate-visit.ts';
import { keep } from './keep.ts';
import { Opt, useWorkList } from './kit.tsx';

/** The form that saves the filter in force as a view, or changes one: `of` is the view it changes. */
export function Save({ of }: { readonly of?: SavedView | undefined }) {
  const { p, v, go, run } = useOz();
  const { shape, shut } = useWorkList();
  const was = orderIn(of?.query ?? v.query);
  const [name, setName] = useState(of?.name ?? '');
  const [shared, setShared] = useState(of?.space !== undefined);
  const [plans, setPlans] = useState(of?.plans === true);
  const [sort, setSort] = useState(was.sort ?? VIEW_ORDERS[0]!.sort);
  const [most, setMost] = useState(was.limit ? String(was.limit) : '');
  const orders = VIEW_ORDERS.some((o) => o.sort === sort) || !was.word ? VIEW_ORDERS : [{ sort: was.sort!, word: was.word }, ...VIEW_ORDERS];
  const close = (): void => {
    viewChange.open(undefined);
    shut();
  };
  const save = (e: FormEvent): void => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    close();
    void run('Saving the view', async () => {
      const slug = of?.slug ?? slugOf(title, p.saved.map((s) => s.slug));
      const query = plans ? withOrder(v.query, sort, most ? Number(most) : undefined) : v.query;
      const space = of ? of.space : shared ? p.space : undefined;
      await saveView({ slug, name: title, query, plans, ...(space ? { space } : {}) });
      if (!of) await keep(p.kept, slug, keptOf(shape), undefined);
      go({ view: slug, query: undefined, group: undefined, sort: undefined, cols: undefined, rows: undefined });
      return space ? `Everyone in ${p.of?.name ?? 'the space'} sees ${title} now.` : undefined;
    });
  };
  return (
    <form onSubmit={save}>
      <div className="wl-tx">
        <input className="wl-in" value={name} required placeholder="Name the view" aria-label="Name the view" onChange={(e) => setName(e.target.value)} />
      </div>
      {of ? null : (
        <>
          <h4>Who sees it</h4>
          <Opt text="Just me" tick="one" on={!shared} onPick={() => setShared(false)} />
          {p.of?.sharedApi ? <Opt text="Everyone in the space" tick="one" on={shared} onPick={() => setShared(true)} /> : null}
        </>
      )}
      {p.of ? null : (
        <>
          <hr />
          <Opt text="Show it in Plans" small="So you can plan a batch from there" tick="many" on={plans} onPick={() => setPlans(!plans)} />
        </>
      )}
      {plans ? (
        <div className="wl-tx two">
          <label>
            Order
            <select className="wl-in" value={sort} onChange={(e) => setSort(e.target.value)}>
              {orders.map((o) => (
                <option key={o.sort} value={o.sort}>
                  {cap(o.word)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Take at most
            <input className="wl-in" type="number" min={1} max={MOST_PLANNED} step={1} value={most} placeholder={String(MOST_PLANNED)} onChange={(e) => setMost(e.target.value)} />
          </label>
        </div>
      ) : null}
      <div className="wl-tx">
        <button type="submit" className="btn sm primary">
          Save
        </button>
      </div>
    </form>
  );
}
