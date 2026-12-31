/**
 * A space as its stakeholder opens it (VAN-3155 point 13): their own
 * requests, the rest of the queue, and the roadmap. stakeholder-page.ts
 * lays it out; every row opens the item's public view.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { StakeholderPage, StakeList, StakeRow } from '../../../hub/src/web/stakeholder-page.ts';
import { PageHeader, Ring } from '../kit/marks.tsx';
import { nameOf } from '../lib/people.ts';

const WHEN: Readonly<Record<StakeholderPage['roadmap'][number]['when'], string>> = { now: 'Now', next: 'Next', later: 'Later', unplaced: 'Not placed yet', done: 'Done' };

const askedBy = (n: number): string => (n === 1 ? '1 person asked for it' : `${n} people asked for it`);

function Rows({ rows }: { readonly rows: readonly StakeRow[] }) {
  return (
    <div className="ib-list-flat">
      {rows.map((r) => (
        <a key={r.key} className="ib-row" href={r.href}>
          <Ring cls={r.cls} />
          <span className="ib-t">
            <b>{r.title}</b>
            <span className="ib-why">
              <span className="ib-key">{r.key}</span>
              <span>{r.state}</span>
              <span>{r.owner ? `Owner ${nameOf(r.owner)}` : 'No owner'}</span>
              {r.asked ? <span>{askedBy(r.asked)}</span> : null}
            </span>
          </span>
          <span className="ib-side">{r.asked === undefined ? `Filed ${r.filed}` : null}</span>
        </a>
      ))}
    </div>
  );
}

function Pager({ l }: { readonly l: Pick<StakeList, 'next' | 'back'> }) {
  if (!l.next && !l.back) return null;
  return (
    <p className="stk-pager">
      {l.back ? (
        <a className="btn sm" href={l.back}>
          Back
        </a>
      ) : null}
      {l.next ? (
        <a className="btn sm" href={l.next}>
          Show more
        </a>
      ) : null}
    </p>
  );
}

function List({ id, title, l, empty }: { readonly id: string; readonly title: string; readonly l: StakeList; readonly empty: string }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>
        {title} <span className="n">{l.total}</span>
      </h2>
      {l.rows.length ? <Rows rows={l.rows} /> : <p className="none-here">{empty}</p>}
      <Pager l={l} />
    </section>
  );
}

export function StakeholderView({ view: m }: { readonly view: ViewOf<'stakeholder'> }) {
  return (
    <div className="stakepage">
      <PageHeader
        tile={{ form: 'icon', icon: 'layers' }}
        title={m.name}
        sub={['You are a stakeholder here: you ask, watch, and read']}
        actions={
          m.file ? (
            <a className="btn sm primary" href={m.file}>
              New request
            </a>
          ) : undefined
        }
      />
      <List id="stk-mine" title="Your requests" l={m.mine} empty="You have asked for nothing here yet." />
      <List id="stk-queue" title="Other open requests" l={m.queue} empty="Nobody else has an open request here." />
      <section aria-labelledby="stk-plan">
        <h2 id="stk-plan">
          Roadmap <span className="n">{m.planned.total}</span>
        </h2>
        {m.roadmap.length ? (
          m.roadmap.map((g) => (
            <div key={g.when}>
              <h3>{WHEN[g.when]}</h3>
              <Rows rows={g.rows} />
            </div>
          ))
        ) : (
          <p className="none-here">Nothing is on the roadmap yet.</p>
        )}
        <Pager l={m.planned} />
      </section>
    </div>
  );
}
