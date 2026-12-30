/**
 * The Showcases list (VAN-3143): every showcase of a workspace, or of every
 * workspace the reader may open, newest first. A row opens the page inside
 * Vantage, where it downloads too; its key opens the item it is on.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ShowcaseRow } from '../../../hub/src/web/showcases-page.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader } from '../kit/marks.tsx';

function Row({ r }: { readonly r: ShowcaseRow }) {
  return (
    <li className="sc-row">
      <a className="sc-open" href={r.href}>
        <b>{r.title}</b>
        <span className="sc-line">{r.sentence}</span>
      </a>
      <span className="sc-meta">
        <KeyChip k={r.key} href={r.item} />
        {r.space ? <span>{r.space}</span> : null}
        {r.release ? <span className="sc-rel">{r.release}</span> : null}
        {r.due ? <span className="pill warn">New edition due</span> : null}
        <time dateTime={r.date}>{r.day}</time>
      </span>
    </li>
  );
}

export function ShowcasesView({ view: m }: { readonly view: ViewOf<'showcases'> }) {
  const where = m.space ? `in ${m.space.name}` : 'in every space you can open';
  return (
    <div className="st-body wide">
      <PageHeader tile={{ form: 'icon', icon: 'book' }} title="Showcases" sub={[m.total === 1 ? '1 showcase' : `${m.total} showcases`]} />
      {m.asked ? (
        <section className="sc-asked" aria-label="Asked for">
          <h2>
            <Icon name="flame" size={14} /> Asked for, no page yet
          </h2>
          <ol className="sc-list">
            {m.asked.map((r) => (
              <li className="sc-row" key={r.key}>
                <a className="sc-open" href={r.href}>
                  <b>{r.title}</b>
                  {r.audience ? <span className="sc-line">For {r.audience}</span> : null}
                </a>
                <span className="sc-meta">
                  <KeyChip k={r.key} href={r.href} />
                  {r.space ? <span>{r.space}</span> : null}
                  <span>{r.state}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {m.rows.length ? (
        <ol className="sc-list">
          {m.rows.map((r) => (
            <Row key={r.key} r={r} />
          ))}
        </ol>
      ) : (
        <p className="none-here">No showcase yet. A finished item with pieces gets one where the showcase job is installed. To ask for one, open an item and pick Ask for a showcase in its menu.</p>
      )}
      {m.newer || m.older ? (
        <p className="sc-more">
          {m.newer ? (
            <a className="btn sm" href={m.newer}>
              Newer
            </a>
          ) : null}
          {m.older ? (
            <a className="btn sm" href={m.older}>
              Older
            </a>
          ) : null}
        </p>
      ) : null}
      {m.space ? (
        <p className="sc-more">
          <a className="link" href="/showcases">
            Showcases in every space
          </a>
        </p>
      ) : null}
    </div>
  );
}
