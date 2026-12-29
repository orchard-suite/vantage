/**
 * The card a press on the map opens (VAN-3180): what the tile holds, where
 * its work stands and which plans it is in, and what can be done with it.
 * It opens beside its tile, or at the foot of a phone. Nothing on the map
 * moves until one of its presses is made.
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Icon } from '../kit/icon.tsx';
import { count, sizeWord } from './orchestrate-model.ts';
import { Dot, hrefOf, openItem, useOz, usePlans, waitsOn } from './orchestrate-kit.tsx';
import { PlanMenu } from './orchestrate-dock.tsx';
import { epicsIn, heldBehind } from './orchestrate-starts.ts';
import { cardOf, itemLine, type Tile } from './orchestrate-tiles.ts';
import { newPlanOf, pickedOf } from './orchestrate-picks.ts';

const WIDE = 344;

/** Beside its tile, on the side with room, and inside the map. */
function useBeside(card: RefObject<HTMLDivElement | null>, frame: RefObject<HTMLDivElement | null> | undefined, key: string, menu: boolean): CSSProperties {
  const [at, set] = useState<CSSProperties>(frame ? { visibility: 'hidden' } : {});
  useLayoutEffect(() => {
    const [el, map] = [card.current, frame?.current];
    const tile = map?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(key)}"]`);
    if (!el || !map || !tile) return;
    const [r, t] = [tile.getBoundingClientRect(), map.getBoundingClientRect()];
    let x = r.right - t.left + 8;
    if (x + WIDE > t.width) x = r.left - t.left - WIDE - 8;
    if (x < 0) x = Math.max(0, Math.min(r.left - t.left + 12, t.width - WIDE));
    set({ left: x, top: Math.max(0, Math.min(r.top - t.top, t.height - el.offsetHeight)) });
  }, [card, frame, key, menu]);
  return at;
}

export function Card({ t, frame, close }: { readonly t: Tile; /** The map it opens in, beside its tile; none draws it at the foot of a phone. */ readonly frame?: RefObject<HTMLDivElement | null>; readonly close: () => void }) {
  const { p, v, n, go, busy, run } = useOz();
  const plans = usePlans();
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const at = useBeside(ref, frame, t.key, menu);
  const c = cardOf(t.sum, n);
  const from = new Set([t.key]);
  const loose = !t.item && !t.href;
  const lane = t.lane ? n.lane.get(t.lane) : undefined;
  const take = pickedOf(p, n, new Set(t.rows.filter((r) => !(r.plan && n.plan[r.plan])).map((r) => r.key)));
  const stay = t.sum.open - c.free;
  // Work in a space the reader only reads goes in no plan of theirs.
  const free = c.free - t.rows.filter((r) => r.reads && !(r.plan && n.plan[r.plan])).length;
  // The rows behind its counts may still be on their way.
  const wait = busy !== undefined || !t.rows.length;
  const epic = t.href && !p.work?.rest ? epicsIn(p, t.lane).find((e) => e.epic === t.key) : undefined;
  const behind = epic && heldBehind(p, epic);
  const first = (): void =>
    void run('Putting it first', async () => {
      const { changed, refused } = await waitsOn(behind!.keys, t.key);
      const no = refused.length ? ` Not held: ${refused.join('; ')}` : '';
      if (!changed.length) return `Nothing changed.${no}`;
      return { text: `${count(changed.length, 'part')} now ${changed.length === 1 ? 'waits' : 'wait'} for ${t.key}.${no}`, undo: async () => void (await waitsOn(changed, t.key, true)) };
    });
  const add = menu ? (
    <div className="sub">
      <PlanMenu keys={take.go} from={from} close={() => setMenu(false)} />
    </div>
  ) : null;
  const plan = (key: string) => hrefOf(p, { tab: 'plans', at: key });
  return (
    <div className={`card${frame ? '' : ' sheet'}`} ref={ref} style={at} role="dialog" aria-label={t.title} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="x" aria-label="Close" onClick={close}>
        <Icon name="close" size={14} />
      </button>
      <h4>{t.title}</h4>
      {t.item ? (
        <>
          <span className="m">
            <span className="k">{t.item.key}</span>
            {t.item.size ? ` · ${sizeWord(t.item.size)}` : ''} · {itemLine(t.item)}
          </span>
          {t.item.go && t.item.go !== itemLine(t.item) ? <span className="m">{t.item.go}</span> : null}
          <span className="m">
            {c.plans[0] ? (
              <>
                In{' '}
                <a className="pl" href={plan(c.plans[0][0])}>
                  {c.plans[0][1]}
                </a>
              </>
            ) : (
              'In no plan'
            )}
          </span>
        </>
      ) : (
        <>
          <span className="m">
            {loose ? null : (
              <>
                <span className="k">{t.key}</span> ·{' '}
              </>
            )}
            {lane ? `${lane} · ` : ''}
            {t.sum.open} open
          </span>
          <dl>
            {c.stands.map(([word, num, color]) => (
              <div key={word}>
                <dd>
                  <Dot c={color} /> {word}
                </dd>
                <dd className="v">{num}</dd>
              </div>
            ))}
          </dl>
          <dl>
            <dt>Where its work is planned</dt>
            {c.plans.map(([key, title, num]) => (
              <div key={key}>
                <dd>
                  <a className="pl" href={plan(key)}>
                    {title}
                  </a>
                </dd>
                <dd className="v">{num}</dd>
              </div>
            ))}
            <div>
              <dd>In no plan</dd>
              <dd className="v">{c.free}</dd>
            </div>
          </dl>
        </>
      )}
      <div className="acts">
        {t.item ? null : (
          <>
            <button type="button" onClick={() => go({ in: t.key })}>
              <b>Look inside</b>
              <small>{t.sum.open === 1 ? 'Its one item takes the whole map' : `Its ${count(t.sum.open, 'item')} take the whole map`}</small>
            </button>
            <a href={hrefOf(p, { tab: 'work', view: undefined, ...(loose ? { program: t.lane, query: 'epic: none state: open' } : { query: `epic: ${t.key} state: open` }) })}>
              <b>See them as a list</b>
            </a>
          </>
        )}
        {!t.item && free > 0 ? (
          <button type="button" disabled={wait} onClick={() => void plans.make(newPlanOf(p, v, n, from).title, newPlanOf(p, v, n, from).from, take.go)}>
            <b>Make a plan from the {free === 1 ? 'one' : free} {free === c.free ? 'in no plan' : 'you can edit'}</b>
            {stay ? (
              <small>
                The {stay} in {c.plans.length === 1 ? c.plans[0]![1] : 'other plans'} {stay === 1 ? 'stays' : 'stay'} there
              </small>
            ) : null}
          </button>
        ) : null}
        {free > 0 ? (
          <>
            <button type="button" aria-expanded={menu} disabled={wait} onClick={() => setMenu(!menu)}>
              <b>
                {t.item ? 'Add it to a plan' : `Add the ${free} to a plan`} <Icon name="chevron" size={11} />
              </b>
            </button>
            {add}
          </>
        ) : null}
        {t.item && t.item.state !== 'building' && (t.item.yes || !t.item.reads) ? (
          <button type="button" disabled={busy !== undefined} onClick={() => plans.start([t.item!.key])}>
            <b>{t.item.yes ? `Ask ${t.item.yes} to start it` : 'Start it now'}</b>
          </button>
        ) : null}
        {behind?.keys.length ? (
          <button type="button" disabled={wait} onClick={first}>
            <b>Put this first</b>
            <small>
              {count(behind.keys.length, 'part')} in {count(behind.epics, 'other epic')} would wait for it{behind.keys.length > 1 ? ', and the rest wait on those' : ''}
            </small>
          </button>
        ) : null}
        {t.item || t.href ? (
          <button type="button" onClick={() => openItem(t.item?.href ?? t.href!)}>
            <b>Open its page</b>
          </button>
        ) : null}
      </div>
    </div>
  );
}
