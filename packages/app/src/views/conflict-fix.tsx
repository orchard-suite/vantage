/**
 * A conflict's suggested fix, the one way the conflict page and the Desk's
 * stage both draw it (VAN-3072, VAN-5017): a headline that says the fix, with
 * each record's key as its chip, and each record as a card with its role, the
 * change in place or the passages that clash, and its whole text folded.
 */
import type { FixAlso, FixBody, FixCard, FixPart } from '../../../hub/src/web/conflict-fix.ts';
import { KeyChip, Seal } from '../kit/marks.tsx';
import { ProseBlock } from './desk-marks.tsx';

/** The headline's words, each record's key a chip. */
export function FixHeadline({ parts }: { readonly parts: readonly FixPart[] }) {
  return (
    <>
      {parts.map((p, i) => (typeof p === 'string' ? p : <KeyChip key={i} k={p.k} href={p.href} />))}
    </>
  );
}

function Body({ b }: { readonly b: FixBody }) {
  switch (b.kind) {
    case 'redline':
      return (
        <>
          {b.moved ? <p className="cf-moved">{b.moved}</p> : null}
          {b.field ? <p className="cf-in">In its {b.field}</p> : null}
          <ProseBlock p={b.prose} className="cf-redline" />
        </>
      );
    case 'new':
      return <ProseBlock p={b.prose} className="cf-redline" />;
    case 'quotes':
      return (
        <>
          {b.quotes.map((q, i) => (
            <blockquote key={i} className="cf-quote" dangerouslySetInnerHTML={{ __html: q.html }} />
          ))}
        </>
      );
  }
}

function Card({ c }: { readonly c: FixCard }) {
  return (
    <section className={`cf-rec${c.role ? ` cf-is-${c.role.kind}` : ''}`} aria-label={c.key}>
      <header>
        <Seal status={c.status} />
        <KeyChip k={c.key} href={c.href} />
        {c.role ? <span className={`cf-tag cf-${c.role.kind}`}>{c.role.words}</span> : null}
        <span className="cf-day">{c.day}</span>
      </header>
      <h3>{c.title}</h3>
      <Body b={c.body} />
      {c.whole ? (
        <details className="cf-whole">
          <summary>Read all of {c.key}</summary>
          <ProseBlock p={c.whole} />
        </details>
      ) : null}
    </section>
  );
}

/** Every record of the fix as a card, the one that changes first. */
export function FixCards({ cards }: { readonly cards: readonly FixCard[] }) {
  return (
    <div className="cf-cards">
      {cards.map((c) => (
        <Card key={c.key} c={c} />
      ))}
    </div>
  );
}

/** The other challenges one ruling takes with this one, each a link to rule it alone. */
export function FixAlsoList({ also }: { readonly also: readonly FixAlso[] }) {
  return (
    <div className="cf-also">
      <p>One ruling takes {also.length === 1 ? 'this better way too' : `these ${also.length} better ways too`}. Open one to rule on it alone.</p>
      <ul>
        {also.map((a) => (
          <li key={a.href}>
            <a href={a.href}>{a.name}</a>
            {a.why ? <span>{a.why}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
