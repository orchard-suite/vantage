/**
 * The head of an item's move panel in its look (hub/src/web/item-hero.ts):
 * a certified item's certificate, with its seal; work building or at rest;
 * an item on someone's word or dropped. The look's tone is the panel's
 * (look-item-hero.ts); the facts below say what backs it.
 */
import { useId, type ReactNode } from 'react';
import type { Hero } from '../../../hub/src/web/item-hero.ts';

/** The certificate's seal: a toothed ring, the words round it, and a check. It stamps in once and holds still. */
function SealMark() {
  // A peek and the page may draw two seals at once, so the arc's id is the drawing's own.
  const arc = useId();
  return (
    <svg className="ih-seal" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <path id={arc} d="M60 60 m-38 0 a38 38 0 1 1 76 0 a38 38 0 1 1 -76 0" />
      </defs>
      <circle className="ih-teeth" cx="60" cy="60" r="53" />
      <circle className="ih-disc" cx="60" cy="60" r="50" />
      <circle className="ih-face" cx="60" cy="60" r="44" />
      <text className="ih-words">
        <textPath href={`#${arc}`}>CERTIFIED · COMPLETE · VERIFIED ·</textPath>
      </text>
      <circle className="ih-dot" cx="60" cy="60" r="24" />
      <path className="ih-check" d="M49 60.5l7.5 7.5 14.5-15" />
    </svg>
  );
}

export function HeroHead({ h, tools }: { readonly h: Hero; readonly tools: ReactNode }) {
  return (
    <div className="ih">
      {h.look === 'certified' ? <SealMark /> : null}
      <div className="ih-main">
        <div className="ih-top">
          <p className="ih-eye">{h.eyebrow}</p>
          {tools}
        </div>
        <p className="ih-head">{h.head}</p>
        <p className="ih-line">{h.line}</p>
        {h.facts.length ? (
          <ul className="ih-facts">
            {h.facts.map((f) => (
              <li key={f.small}>
                <strong>{f.big}</strong>
                {f.small}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
