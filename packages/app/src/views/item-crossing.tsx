/**
 * Where one piece of work sits, inside its card: a line for its epic, a
 * line for each feature it names, and a line for what comes before and
 * after it, crossing at the item itself. What shipped stands on its left,
 * what has not on its right, one small square for each piece of work; a
 * square is a link, and says its title on hover and on focus.
 */
import { useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { Around, Crossing as Model, FeatureRow, Neighbour, Square, SquareAt } from '../../../hub/src/web/item-crossing.ts';
import { Icon } from '../kit/icon.tsx';
import { linkPlace } from '../kit/link-marks.ts';
import { placeProps } from '../kit/web-link.tsx';
import { Picker } from './item-feature.tsx';

const AT_WORDS: Readonly<Record<SquareAt, string>> = { shipped: 'Shipped', working: 'Under way', later: 'To do' };

/** How many neighbours a side names before a press names the rest. */
const NAMED = 3;

/** Whether the card has a crossing to draw. */
export const crosses = (m: ItemModel): boolean => !!m.crossing && (!!(m.crossing.epic && m.partOf) || m.crossing.features.length > 0 || !!m.crossing.waits);

function Squares({ all }: { readonly all: readonly Square[] }) {
  if (!all.length) return null;
  return (
    <span className="cx-q">
      {all.map((s, i) =>
        s.url && s.title ? <a key={s.url} className={s.at} href={s.url} aria-label={`${s.title}. ${AT_WORDS[s.at]}`} data-card-title={s.title} data-card-line={AT_WORDS[s.at]} /> : <i key={i} className={s.at} role="img" aria-label={`Work you may not see. ${AT_WORDS[s.at]}`} />,
      )}
    </span>
  );
}

/** The item itself, where the lines cross. */
function Here({ c }: { readonly c: Model }) {
  return (
    <span className="cx-m">
      <i className={c.at} role="img" aria-label={`This ${c.word}. ${AT_WORDS[c.at]}`} />
    </span>
  );
}

const restWords = (n: Around['count']): string => [n.working ? `${n.working} under way` : '', n.later ? `${n.later} to do` : ''].filter(Boolean).join(', ') || 'Nothing else to do';

function Row({ c, kind, name, sub, around: a }: { readonly c: Model; readonly kind: ReactNode; readonly name: ReactNode; readonly sub?: ReactNode; readonly around: Around }) {
  return (
    <div className="cx-r">
      <div className="cx-l">
        <small>{kind}</small>
        {name}
        {sub}
      </div>
      <div className={a.shipped.length ? 'cx-b on' : 'cx-b'}>
        <small>{`${a.count.shipped || 'None'} shipped`}</small>
        <Squares all={a.shipped} />
      </div>
      <Here c={c} />
      <div className={a.rest.length ? 'cx-a on' : 'cx-a'}>
        <Squares all={a.rest} />
        <small>{restWords(a.count)}</small>
      </div>
    </div>
  );
}

/** Its epic, with the steps above it on a press and a mark when the epic's move is the reader's. */
function EpicRow({ c, epic, up }: { readonly c: Model; readonly epic: NonNullable<Model['epic']>; readonly up: NonNullable<ItemModel['partOf']> }) {
  const [open, setOpen] = useState(false);
  const p = up.parent;
  return (
    <Row
      c={c}
      around={epic}
      kind={
        <>
          Epic
          {up.above.length ? (
            <button type="button" className="cx-up" aria-expanded={open} aria-label="What this epic is part of" onClick={() => setOpen(!open)}>
              <Icon name="more" size={15} />
            </button>
          ) : null}
        </>
      }
      name={
        <a className="cx-n" href={p.url} title={`${p.key}, ${p.idle ? 'nothing running' : p.state.text}`}>
          {p.title}
        </a>
      }
      sub={
        open || p.asks || epic.hidden ? (
          <span className="cx-s">
            {open ? (
              <span>
                Part of{' '}
                {up.above.map((x, i) => (
                  <span key={x.key}>
                    {i ? ' › ' : null}
                    <a href={x.url} title={`${x.key}, ${x.state.text}`}>
                      {x.title}
                    </a>
                  </span>
                ))}
              </span>
            ) : null}
            {p.asks ? <span className="ic-up-ask">Waits on you</span> : null}
            {epic.hidden ? <span>{`${epic.hidden} more you may not see`}</span> : null}
          </span>
        ) : null
      }
    />
  );
}

/** A feature's page in the catalog: a new tab where that is another site, which its hover card names. */
const doorOf = (href: string) => {
  const place = linkPlace(href, location.origin);
  return place ? placeProps(place) : { href };
};

/** One feature it names: where it stands in the product, its doors, and the other work on it. */
function FeatureLine({ c, f, change }: { readonly c: Model; readonly f: FeatureRow; readonly change?: ReactNode }) {
  return (
    <Row
      c={c}
      around={f}
      kind={`Changes this part of ${f.product ?? 'the product'}`}
      name={
        f.href ? (
          <a className="cx-n" {...doorOf(f.href)}>
            {f.title}
          </a>
        ) : (
          <span className="cx-n">{f.title}</span>
        )
      }
      sub={
        f.status || f.open || f.guide || change ? (
          <span className="cx-s">
            {f.status ? <span>{f.status}</span> : null}
            {f.open ? <a href={f.open}>Open it</a> : null}
            {f.guide ? <a href={f.guide}>Read its guide</a> : null}
            {change}
          </span>
        ) : null
      }
    />
  );
}

/** The open work on one side of it, each by its name. */
function Names({ all }: { readonly all: readonly Neighbour[] }) {
  const [more, setMore] = useState(false);
  return (
    <>
      {(more ? all : all.slice(0, NAMED)).map((x, i) => (
        <span key={x.url ?? i} className="cx-w">
          <i className={x.at} role="img" aria-label={AT_WORDS[x.at]} />
          <span>
            {x.url ? <a href={x.url}>{x.title}</a> : x.title}
            {x.yours ? <> <span className="ic-up-ask">Waits on you</span></> : null}
          </span>
        </span>
      ))}
      {all.length > NAMED && !more ? (
        <button type="button" className="oi-link" onClick={() => setMore(true)}>{`and ${all.length - NAMED} more`}</button>
      ) : null}
    </>
  );
}

function WaitsRow({ c, w }: { readonly c: Model; readonly w: NonNullable<Model['waits']> }) {
  return (
    <div className="cx-r cx-wait">
      <div className="cx-l">
        <span className="cx-n">What comes before and after</span>
      </div>
      <div className={w.before.length ? 'cx-b dot' : w.over ? 'cx-b on' : 'cx-b'}>{w.before.length ? <Names all={w.before} /> : <small>{w.over ? w.over === 1 ? 'What it waited on is done' : `All ${w.over} it waited on are done` : 'Waits on nothing'}</small>}</div>
      <Here c={c} />
      <div className={w.after.length ? 'cx-a dot' : 'cx-a'}>{w.after.length ? <Names all={w.after} /> : <small>Nothing waits on it</small>}</div>
    </div>
  );
}

export function Crossing({ m }: { readonly m: ItemModel }) {
  const [picking, setPicking] = useState(false);
  const c = m.crossing;
  if (!c || !crosses(m)) return null;
  const change = m.place?.edit ? (
    <button type="button" className="cx-quiet" aria-expanded={picking} onClick={() => setPicking(!picking)}>
      Change
    </button>
  ) : null;
  return (
    <div className="cx" role="group" aria-label="Where it sits">
      <div className="cx-g">
        <div className="cx-h" aria-hidden="true">
          <b>{`This ${c.word}`}</b>
        </div>
        <div className="cx-box" aria-hidden="true" />
        {c.epic && m.partOf ? <EpicRow c={c} epic={c.epic} up={m.partOf} /> : null}
        {c.features.map((f, i) => (
          <FeatureLine key={f.key} c={c} f={f} change={i ? null : change} />
        ))}
        {c.waits ? <WaitsRow c={c} w={c.waits} /> : null}
      </div>
      {picking && m.place ? <Picker item={m.key} place={m.place} close={() => setPicking(false)} /> : null}
    </div>
  );
}
