/**
 * A text the text space answers, as a page (VAN-3031, VAN-0003): a scope's
 * status edition with the editions before it, or a program's card or one
 * part of it. Its body is the Markdown the hub rendered; every call an
 * agent would make to read more is a link in it.
 */
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';

export function TextPageView({ view: m }: { readonly view: ViewOf<'text'> }) {
  return (
    <div className="dec-page">
      <PageHeader tile={{ form: 'icon', icon: 'page' }} above={<span className="ref">{m.ref}</span>} title={m.title} />
      {m.facts.length ? (
        <div className="dec-meta">
          {m.facts.map((f) => (
            <div key={f.label}>
              <span className="caps">{f.label}</span>
              <b>{f.value}</b>
            </div>
          ))}
        </div>
      ) : null}
      {m.back ? (
        <p>
          <a href={m.back.href}>{m.back.text}</a>
        </p>
      ) : null}
      <article className="dec-body" dangerouslySetInnerHTML={{ __html: m.body.html }} />
      {m.editions.length ? (
        <section className="dec-body" aria-labelledby="tp-editions">
          <h2 id="tp-editions">Editions</h2>
          <ul className="dec-links">
            {m.editions.map((e) => (
              <li key={e}>
                <code>{e}</code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
