/**
 * Plans from a view (VAN-3211): the views in the list at the left of
 * Plans, in one group that folds, and the one in view with its next batch
 * of work. Its one main press makes a plan of the batch and has an agent
 * check it; it starts no builders.
 */
import { useState } from 'react';
import type { BatchRow, ViewBatch } from '../../../hub/src/web/orchestrate-page-model.ts';
import { Icon } from '../kit/icon.tsx';
import { dayText, sizeWord, typeWord } from './orchestrate-model.ts';
import { saveView } from './orchestrate-save.tsx';
import { Dot, Drop, hrefOf, Line, useOz, usePlans } from './orchestrate-kit.tsx';
import { viewChange } from './orchestrate-visit.ts';

const FOLD = 'orchestrate.views.folded';

function folded(): boolean {
  try {
    return localStorage.getItem(FOLD) === '1';
  } catch {
    return false;
  }
}

/** The group of views in the list, which keeps its fold from one visit to the next. */
export function ViewGroup() {
  const { p } = useOz();
  const [shut, setShut] = useState(folded);
  const flip = (): void => {
    setShut(!shut);
    try {
      localStorage.setItem(FOLD, shut ? '0' : '1');
    } catch {
      // A browser that keeps nothing opens it again on the next visit.
    }
  };
  return (
    <section>
      <h3 className="fold">
        <button type="button" aria-expanded={!shut} onClick={flip}>
          <Icon name="chevron" size={12} {...(shut ? { className: 'shut' } : {})} />
          <span>From a view</span>
          {p.views.length ? <i>{p.views.length}</i> : null}
        </button>
      </h3>
      {shut ? null : p.views.length ? (
        p.views.map((x) => (
          <a key={x.at} className={`sl${x.at === p.at ? ' on' : ''}`} href={hrefOf(p, { at: x.at })} {...(x.at === p.at ? { 'aria-current': 'page' as const } : {})}>
            <b>
              <span>{x.name}</span>
              <i>{x.n}</i>
            </b>
            <small>{x.says}</small>
          </a>
        ))
      ) : (
        <div className="none">Nothing. Save a view on the Work tab, and tick Show it in Plans.</div>
      )}
    </section>
  );
}

/** What the batch is, in a line: the next 10 of 47, oldest first. */
const batchWords = (b: ViewBatch): string => `${b.rows.length < b.total ? `The next ${b.rows.length} of ${b.total.toLocaleString('en-US')}` : `All ${b.total}`}${b.order ? `, ${b.order}` : ''}.`;

const waitWords = (r: BatchRow): string => (r.waits?.length ? `waits on ${r.waits[0]}${r.waits.length > 1 ? ` and ${r.waits.length - 1} more` : ''}` : r.waits ? 'waits on an answer' : '');

/** A view in view: its next batch, in its own order, and the one press that plans it. */
export function PlanBatch({ b }: { readonly b: ViewBatch }) {
  const { p, busy, today } = useOz();
  const plans = usePlans();
  const n = b.rows.length;
  const ready = b.rows.filter((r) => !r.waits);
  const waits = b.rows.filter((r) => r.waits);
  const plan = (): void => {
    const name = `${b.name}, ${dayText(today, today)}`;
    const same = p.plans.filter((x) => x.title === name || x.title.startsWith(`${name} (`)).length;
    void plans.batch(same ? `${name} (${same + 1})` : name, b.slug ? b.at : `view:${b.at}`, b.rows.map((r) => r.key));
  };
  return (
    <>
      <div className="ph">
        <div className="r">
          <h2>{b.name}</h2>
          <button type="button" className="btn p" disabled={busy !== undefined || !n} onClick={plan}>
            {n ? `Plan these ${n}` : 'Nothing to plan'}
          </button>
          {b.slug ? <ViewMore b={b} slug={b.slug} /> : null}
        </div>
        <p>{n ? `${batchWords(b)} Planning them starts no builders. An agent checks them first.` : 'Nothing it finds is free to plan now. Work that joins a plan leaves the view.'}</p>
        {n ? (
          <div className="facts">
            <span>
              <b>{ready.length}</b> can start now
            </span>
            {waits.length ? (
              <span>
                <b>{waits.length}</b> {waits.length === 1 ? 'waits' : 'wait'} on something first
              </span>
            ) : null}
            {b.total > n ? (
              <span>
                <b>{(b.total - n).toLocaleString('en-US')}</b> left for next time
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="orows">
        <Group c="ready" name="Ready" rows={ready} />
        <Group c="waiting" name="Waiting" rows={waits} />
      </div>
    </>
  );
}

function Group({ c, name, rows }: { readonly c: string; readonly name: string; readonly rows: readonly BatchRow[] }) {
  if (!rows.length) return null;
  return (
    <section aria-label={name}>
      <h3 className="gh">
        <Dot c={c} />
        {name} {rows.length}
        <span>in the order the view gives</span>
      </h3>
      {rows.map((r, i) => (
        <div className="row" key={r.key}>
          <span className="n">{i + 1}</span>
          <a className="k" href={r.href}>
            {r.key}
          </a>
          <span className="t">
            <a href={r.href}>{r.title}</a>
          </span>
          <span className="m">{waitWords(r)}</span>
          <span className="m el">{typeWord(r.type)}</span>
          <span className="sz" title={sizeWord(r.size)}>
            {r.size}
          </span>
        </div>
      ))}
    </section>
  );
}

/** What a view of the reader's own takes besides planning it. */
function ViewMore({ b, slug }: { readonly b: ViewBatch; readonly slug: string }) {
  const { run, go } = useOz();
  const show = (plans: boolean): Promise<void> => saveView({ ...b, slug, plans });
  return (
    <Drop label={<Icon name="more" size={16} />} className="btn g" title="More" chevron={false} right>
      {(close) => (
        <>
          <Line
            text="Change the view"
            onPick={() => {
              close();
              viewChange.open(slug);
              go({ tab: 'work', at: undefined, view: slug, query: undefined });
            }}
          />
          <Line
            text="Hide it from Plans"
            onPick={() => {
              close();
              void run('Hiding it', async () => {
                await show(false);
                go({ at: undefined });
                return { text: `${b.name} is hidden from Plans. It stays on the Work tab.`, undo: () => show(true) };
              });
            }}
          />
        </>
      )}
    </Drop>
  );
}
