/**
 * The Focus view of the Work tab: a short section for what waits on the
 * reader, one for what moves now, and one for what is up and not started,
 * each with a colored dot, its count, and a link to all of it. The rest of
 * the work is a shelf of counts under them, each a link to its list. Rows
 * are the list's own rows, so they open in the peek like any other.
 */
import type { ListRow } from '../../../../hub/src/web/list/model.ts';
import type { FocusSection } from '../../../../hub/src/web/work-focus.ts';
import { useList } from './acts.tsx';
import { Row } from './rows.tsx';

const NONE: Record<FocusSection['id'], string> = { yours: 'Nothing here waits on you.', moving: 'Nothing is under way.', up: 'Nothing waits to start.' };

function Section({ s, rows }: { readonly s: FocusSection; readonly rows: ReadonlyMap<string, ListRow> }) {
  const shown = s.keys.flatMap((k) => {
    const r = rows.get(k);
    if (!r) return [];
    const asks = s.asks?.[k];
    return [asks ? { ...r, sub: { kind: 'text' as const, text: asks } } : r];
  });
  return (
    <section className={`fc-sec fc-${s.id}`} aria-labelledby={`fc-${s.id}`}>
      <h2 id={`fc-${s.id}`}>
        <span className="fc-dot" aria-hidden="true" />
        {s.title}
        <span className="n">{s.total}</span>
      </h2>
      {shown.length ? (
        <div className="ls-rows" role="list">
          {shown.map((r) => (
            <Row key={r.key} r={r} />
          ))}
        </div>
      ) : (
        <p className="fc-none">{NONE[s.id]}</p>
      )}
      {s.all && s.total > shown.length ? (
        <a className="fc-all" href={s.all}>
          {s.id === 'yours' ? `All ${s.total} in your Inbox` : `All ${s.total}`}
        </a>
      ) : null}
    </section>
  );
}

export function FocusRows() {
  const l = useList();
  const f = l.src.focus;
  if (!f) return null;
  const rows = new Map(l.src.rows.map((r) => [r.key, r]));
  return (
    <div className={`ls ls-list fc ${l.d.density}`}>
      {f.sections.map((s) => (
        <Section key={s.id} s={s} rows={rows} />
      ))}
      {f.shelf.length ? (
        <nav className="fc-shelf" aria-label="The rest of the work">
          {f.shelf.map((x) => (
            <a key={x.text} href={x.href} className={x.done ? 'done' : undefined}>
              <b>{x.n}</b>
              <span>{x.text}</span>
            </a>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
