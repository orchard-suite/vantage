/**
 * What changed under approved work, on its card (VAN-3111): a row for each
 * change, the first one open, with its words now beside its words then. A
 * link to read it whole opens beside the item, so the reader answers from
 * where they read.
 */
import type { OneCard } from '../../../hub/src/web/item-acts.ts';
import type { Phrase } from '../../../hub/src/tracking/footing-words.ts';
import { peekable } from './desk-peek.tsx';

/** One side of a change: its words, the ones only it says marked. */
function Side({ of, words }: { readonly of: 'was' | 'now'; readonly words: readonly Phrase[] }) {
  const Mark = of === 'was' ? 'del' : 'ins';
  return (
    <p className={of}>
      <i>{of === 'was' ? 'Before' : 'Now'}</i>
      {words.flatMap((w, k) => [k ? ' ' : null, w.own ? <Mark key={k}>{w.t}</Mark> : w.t])}
    </p>
  );
}

export function ItemChanges({ list, hidden, open }: NonNullable<OneCard['changes']> & { readonly open: (href: string) => void }) {
  return (
    <>
      <ul className="nw-ch" aria-label="What changed">
        {list.map((c, i) => (
          <li key={`${c.tag}:${c.open?.name ?? c.title}`}>
            <details open={i === 0}>
              <summary>
                <span className="nw-ch-tag">{c.tag}</span>
                <span className="nw-ch-t">{c.title}</span>
              </summary>
              <div className="nw-ch-b">
                {c.swaps.length ? (
                  <div className="nw-ch-w">
                    {c.swaps.map((s, k) => [s.was?.length ? <Side key={`${k}w`} of="was" words={s.was} /> : null, s.now?.length ? <Side key={`${k}n`} of="now" words={s.now} /> : null])}
                  </div>
                ) : null}
                <p className="nw-ch-m">
                  {c.meta}
                  {list.length === 1 ? <br /> : ' '}
                  {c.open ? (
                    <a
                      href={c.open.href}
                      onClick={(e) => {
                        const href = peekable(e);
                        if (!href) return;
                        e.preventDefault();
                        open(href);
                      }}
                    >
                      {`Read ${c.open.name} beside this`}
                    </a>
                  ) : null}
                </p>
              </div>
            </details>
          </li>
        ))}
      </ul>
      {hidden ? <p className="nw-quiet">{hidden}</p> : null}
    </>
  );
}
