/**
 * Why something is believed (VAN-3221): its reasons, or those of each part
 * of it that has some, with the one that broke first; then what breaks if
 * it is false. An agent reads the same at why/<address> and breaks/<address>.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader } from '../kit/marks.tsx';
import { NamedLink, RestsOn } from '../kit/rests-on.tsx';

export function WhyView({ view: m }: { readonly view: ViewOf<'why'> }) {
  const [one] = m.claims;
  const alone = m.claims.length === 1 && one!.claim.address === m.of.address;
  return (
    <article className="why-page">
      <PageHeader tile={{ form: 'icon', icon: 'link' }} title={m.of.key ? `Why ${m.of.key}` : 'What it rests on'} sub={[<NamedLink key="of" n={m.of} />]} />
      {alone ? (
        <section aria-label="What it rests on">
          <RestsOn claim={one!} />
        </section>
      ) : (
        m.claims.map((c) => (
          <section key={c.claim.address ?? c.claim.name}>
            <h2>
              <NamedLink n={c.claim} />
            </h2>
            <RestsOn claim={c} />
          </section>
        ))
      )}
      {m.claims.length ? null : <p className="none">Nothing in it says what it rests on.</p>}
      <section className="ro" id="breaks">
        <h2>What breaks if it is false</h2>
        {m.breaks.map((b) => (
          <div key={b.title}>
            <h3>{b.title}</h3>
            <ul>
              {b.rows.map((r) => (
                <li key={r.claim.address ?? r.claim.name} className="ro-line">
                  <p>
                    <NamedLink n={r.claim} />
                  </p>
                  <small>{`${r.says.charAt(0).toUpperCase()}${r.says.slice(1)}.`}</small>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {m.breaks.length || m.hidden ? null : <p className="none">Nothing rests on it.</p>}
        {m.hidden ? <p className="none">{`${m.hidden} more ${m.hidden === 1 ? 'rests' : 'rest'} on it in places you cannot open.`}</p> : null}
      </section>
      {m.whole ? null : <p className="none">More rests here than one page holds. Open a part or a source above to go on.</p>}
    </article>
  );
}
