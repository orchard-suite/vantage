/**
 * The views at the left of the work list (VAN-5073): the ones that ship
 * with how much each holds, the reader's own, and what is kept out of the
 * way. It folds away, and a phone opens the same list from the bar.
 */
import { sentenceOf } from '../../../../hub/src/web/worklist-model.ts';
import type { SavedView } from '../../../../hub/src/web/orchestrate-page-model.ts';
import { viewNamed } from '../../../../hub/src/web/orchestrate-filter.ts';
import { Icon } from '../../kit/icon.tsx';
import { useOz } from '../orchestrate-kit.tsx';
import { saveView } from '../orchestrate-save.ts';
import { APART, countsOf, viewsIn } from './model.ts';
import { useWorkList } from './kit.tsx';

/** What a view is called. */
export function useViewName(): string {
  const { p, v } = useOz();
  return viewNamed(v.view)?.name ?? p.saved.find((s) => s.slug === v.view)?.name ?? 'Views';
}

/** The sentence over the list: what it holds, or what is wrong with the filter. */
export function useSentence(): string {
  const { p, v } = useOz();
  const { model } = useWorkList();
  if (v.error) return v.error;
  if (model.reading) return 'Reading the work…';
  const { machines } = p.work ?? {};
  if (v.view === 'machines' && machines !== undefined) return `${machines.toLocaleString('en-US')} ${machines === 1 ? 'item' : 'items'} found by machines.`;
  return sentenceOf(model.tally, v.view);
}

export function Views() {
  const { p, v, today } = useOz();
  const { open, phone, fold, menu } = useWorkList();
  const counts = countsOf(p, today);
  const line = (id: string, name: string) => (
    <button key={id} type="button" className="wl-v" aria-pressed={v.view === id} onClick={() => open(id)}>
      {name}
      {counts[id] === undefined ? null : <i>{counts[id].toLocaleString('en-US')}</i>}
    </button>
  );
  return (
    <>
      <h3>
        Views
        {phone ? null : (
          <button type="button" className="ib" aria-label="Fold the views away" title="Fold the views away" onClick={() => fold(true)}>
            <Icon name="left" size={14} />
          </button>
        )}
      </h3>
      {viewsIn(p).map((x) => line(x.id, x.name))}
      <h3>Yours</h3>
      {p.saved.map((s) => (
        <span className="wl-own" key={s.slug}>
          {line(s.slug, s.name)}
          {s.theirs ? null : <Remove s={s} />}
        </span>
      ))}
      <button type="button" className="wl-v add" data-save="" aria-haspopup="dialog" onClick={(e) => menu('save', e.currentTarget)}>
        + Save this view
      </button>
      <h3>Kept out of the way</h3>
      {APART.map((x) => line(x.id, x.name))}
    </>
  );
}

function Remove({ s }: { readonly s: SavedView }) {
  const { v, go, run } = useOz();
  return (
    <button
      type="button"
      className="wl-rm"
      aria-label={`Remove the view ${s.name}`}
      title="Remove this view"
      onClick={() =>
        void run('Removing the view', async () => {
          await saveView({ ...s, query: '' });
          if (v.view === s.slug) go({ view: undefined, query: s.query }, true);
          return { text: `${s.name} is removed. The work it found is untouched.`, undo: () => saveView(s) };
        })
      }
    >
      <Icon name="close" size={12} />
    </button>
  );
}
