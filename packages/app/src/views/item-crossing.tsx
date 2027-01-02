/**
 * Where one piece of work sits, inside its card: a line for what it waits
 * on and holds up, one for what it is part of, and one for each feature it names.
 * A line of work is one run of small squares, with the item itself among
 * them: what shipped comes before it, what has not after. A square is a
 * link, and says its title on hover and on focus.
 */
import { useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { Around, Crossing as Model, FeatureRow, HereAt, Neighbour, Square } from '../../../hub/src/web/item-crossing.ts';
import type { Stretch } from '@vantage/layout/folded-lane';
import { Icon } from '../kit/icon.tsx';
import { linkPlace } from '../kit/link-marks.ts';
import { placeProps } from '../kit/web-link.tsx';
import { Pulse } from '../kit/stretches.tsx';
import { Picker } from './item-feature.tsx';

const AT_WORDS: Readonly<Record<HereAt, string>> = { shipped: 'Shipped', working: 'Under way', waiting: 'Waiting', later: 'To do' };
const IS_WORDS: Readonly<Record<NonNullable<Neighbour['is']>, string>> = { now: 'Being built now', stopped: 'Stopped' };

/** How many neighbours a side names before a press names the rest. */
const NAMED = 3;

/** Whether the card has a crossing to draw. */
export const crosses = (m: ItemModel): boolean => !!m.crossing && (!!(m.crossing.parent && m.partOf) || m.crossing.features.length > 0 || !!m.crossing.waits);

function Squares({ all }: { readonly all: readonly Square[] }) {
  return (
    <>
      {all.map((s, i) =>
        s.url && s.title ? <a key={s.url} className={s.at} href={s.url} aria-label={`${s.title}. ${AT_WORDS[s.at]}`} data-card-title={s.title} data-card-line={AT_WORDS[s.at]} /> : <i key={i} className={s.at} role="img" aria-label={`Work you may not see. ${AT_WORDS[s.at]}`} />,
      )}
    </>
  );
}

/** The item itself, among the work around it. */
function Here({ c }: { readonly c: Model }) {
  return <i className={`cx-m ${c.at}`} role="img" aria-label={`This ${c.word}. ${AT_WORDS[c.at]}`} />;
}

/** What one line counts, on both sides of the item, and what its reader may not open. */
const counts = (at: HereAt, n: Around['count'], hidden = 0): string =>
  [n.shipped ? `${n.shipped} shipped` : '', `this one ${AT_WORDS[at].toLowerCase()}`, n.working ? `${n.working} under way` : '', n.later ? `${n.later} to do` : '', hidden ? `${hidden} private` : ''].filter(Boolean).join(' \u00b7 ');

function Row({ c, kind, name, sub, around: a, hidden }: { readonly c: Model; readonly kind: ReactNode; readonly name: ReactNode; readonly sub?: ReactNode; readonly around: Around; readonly hidden?: number }) {
  return (
    <div className="cx-r">
      <div className="cx-l">
        <small>{kind}</small>
        {name}
        {sub}
      </div>
      <div className="cx-v">
        <span className="cx-q">
          <Squares all={a.shipped} />
          <Here c={c} />
          <Squares all={a.rest} />
        </span>
        <small>{counts(c.at, a.count, hidden)}</small>
      </div>
    </div>
  );
}

/** What it is part of, named as that page names itself, with the steps above it on a press and a mark when its move is the reader's. */
function ParentRow({ c, parent, up }: { readonly c: Model; readonly parent: NonNullable<Model['parent']>; readonly up: NonNullable<ItemModel['partOf']> }) {
  const [open, setOpen] = useState(false);
  const p = up.parent;
  return (
    <Row
      c={c}
      around={parent}
      hidden={parent.hidden}
      kind={
        <>
          {`Part of the ${parent.word}`}
          {up.above.length ? (
            <button type="button" className="cx-up" aria-expanded={open} aria-label={`What this ${parent.word} is part of`} onClick={() => setOpen(!open)}>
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
        open || p.asks ? (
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
            {x.yours ? <> <span className="ic-up-ask">Waits on you</span></> : x.is ? <> <small>{IS_WORDS[x.is]}</small></> : null}
          </span>
        </span>
      ))}
      {all.length > NAMED && !more ? (
        <button type="button" className="oi-link" onClick={() => setMore(true)}>{`and ${all.length - NAMED} more`}</button>
      ) : null}
    </>
  );
}

/** What it waits on, then the item, then what it holds up: what comes first is read first. */
function WaitsRow({ c, w }: { readonly c: Model; readonly w: NonNullable<Model['waits']> }) {
  return (
    <div className="cx-r">
      <div className="cx-l">
        <span className="cx-n">{w.before.length || w.over ? 'Waits on' : 'Holds up'}</span>
      </div>
      <div className="cx-v cx-wait">
        {w.before.length ? <div className="cx-ws"><Names all={w.before} /></div> : w.over ? <small>{w.over === 1 ? 'What it waited on is done' : `All ${w.over} it waited on are done`}</small> : null}
        <div className="cx-then">
          <span className="cx-w">
            {w.before.length || w.over ? <To /> : null}
            <Here c={c} />
            <span>{`This ${c.word}`}</span>
          </span>
          {w.after.length ? (
            <div className="cx-ws">
              <span className="cx-w"><To /><small>{w.before.length || w.over ? 'Holds up' : 'Then'}</small></span>
              <Names all={w.after} />
            </div>
          ) : (
            <span className="cx-w"><To /><small>Holds up nothing else</small></span>
          )}
        </div>
      </div>
    </div>
  );
}

const To = () => <small aria-hidden="true">{'\u2192'}</small>;

/** How its builder worked while nobody is on it, named, with each kind of wait summed beside it. */
export function HowItWent({ all }: { readonly all: readonly Stretch[] }) {
  return (
    <div className="cx cx-went">
      <div className="cx-r">
        <div className="cx-l">
          <span className="cx-n">How it went</span>
        </div>
        <div className="cx-v">
          <Pulse all={all} size="row" />
        </div>
      </div>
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
        {c.waits ? <WaitsRow c={c} w={c.waits} /> : null}
        {c.parent && m.partOf ? <ParentRow c={c} parent={c.parent} up={m.partOf} /> : null}
        {c.features.map((f, i) => (
          <FeatureLine key={f.key} c={c} f={f} change={i ? null : change} />
        ))}
      </div>
      {picking && m.place ? <Picker item={m.key} place={m.place} close={() => setPicking(false)} /> : null}
    </div>
  );
}
