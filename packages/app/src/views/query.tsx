/**
 * A saved query's page (VAN-3042): its name, owner, and text, then its
 * items as the reader may see them, on the roadmap surface across their
 * kinds, as the timeline or the flow of waits, or as a list a page at a
 * time (VAN-3068).
 */
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';
import { nameOf } from '../lib/people.ts';
import { FlatRows } from './flat-rows.tsx';

const LOOKS = [
  ['roadmap', 'Timeline'],
  ['flow', 'Flow'],
  ['list', 'List'],
] as const;

export function QueryView({ view: m }: { readonly view: ViewOf<'query'> }) {
  const pager =
    m.pages > 1 ? (
      <nav className="reg-filters" aria-label="Pages">
        {m.page > 1 ? (
          <a className="chip" href={`?look=list&page=${m.page - 1}`}>
            Earlier
          </a>
        ) : null}
        <span className="chip" aria-current="page">
          Page {m.page} of {m.pages}
        </span>
        {m.page < m.pages ? (
          <a className="chip" href={`?look=list&page=${m.page + 1}`}>
            Later
          </a>
        ) : null}
      </nav>
    ) : null;
  return (
    <section className="lib" aria-labelledby="q-head">
      <PageHeader tile={{ form: 'search' }} title={m.name} titleId="q-head" sub={[m.owner ? `By ${nameOf(m.owner)}` : 'Your query', `${m.total} item${m.total === 1 ? '' : 's'}`]} />
      <p className="none-here">
        <code>{m.text}</code> · read as you: you see only the items you may open. Agents read it as <code>queries/{m.slug}</code>.
      </p>
      {m.board ? (
        <a className="btn" href={m.board}>
          Open on the Work tab
        </a>
      ) : null}
      <div className="reg-filters" role="group" aria-label="Show as">
        {LOOKS.map(([l, text]) => (
          <a key={l} className="chip" href={`?look=${l}`} {...(m.look === l ? { 'aria-pressed': true } : {})}>
            {text}
          </a>
        ))}
      </div>
      {m.look !== 'list' ? (
        <Roadmap m={m.mount} />
      ) : (
        <>
          {pager}
          <FlatRows rows={m.rows} empty="No item you may see matches it." />
        </>
      )}
    </section>
  );
}
