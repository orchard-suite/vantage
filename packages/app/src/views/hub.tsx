/**
 * The Control room (VAN-5048): the hub as a live map. A headline names what
 * is wrong, each number a link that opens its box. Boxes sit in three
 * columns joined by wires as thick as their traffic, with the band of who
 * runs it under them. A box opens a drawer: what it holds, and the rooms
 * that change it. Under the map, Needs an admin, worst first, and the
 * week's changes by people, each with an Undo where one exists. On a phone
 * the columns stack, the wires go, and the drawer opens under its box.
 */
import { PageHeader, PersonName } from '../kit/marks.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { COLUMN_WORD, type BoxId, type Column, type MapBox, type Wire } from '../../../hub/src/web/hub-map-shape.ts';
import { SPROUT_NAME } from '../../../hub/src/sprout/contract.ts';
import { CallButton } from '../kit/settings.tsx';
import { Time } from '../kit/time.tsx';
import { Pill } from './sprout-console/acts.tsx';
import { Leaf } from './your-sprout.tsx';

type Hub = ViewOf<'hub'>;

/** The width under which the map stacks and the drawer opens under its box. */
const PHONE = '(max-width: 720px)';

function usePhone(): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches);
  useEffect(() => {
    const q = window.matchMedia?.(PHONE);
    if (!q) return;
    const flip = (): void => setOn(q.matches);
    q.addEventListener('change', flip);
    return () => q.removeEventListener('change', flip);
  }, []);
  return on;
}

/** The box the room opens on: the worst one, else the first. */
function first(boxes: readonly MapBox[]): BoxId {
  return (boxes.find((b) => b.tone === 'bad') ?? boxes.find((b) => b.tone === 'warn' && b.issue) ?? boxes[0])!.id;
}

function Node({ b, open, pick }: { readonly b: MapBox; readonly open: boolean; readonly pick: (id: BoxId) => void }) {
  return (
    <button type="button" className={`hb-node ${b.tone}`} data-box={b.id} aria-pressed={open} aria-controls="hb-drawer" onClick={() => pick(b.id)}>
      <b>{b.title}</b>
      <small>{b.small}</small>
      <span className="hb-n">{b.n}</span>
      <span className="hb-st">
        <i className={`hb-dot ${b.tone}`} aria-hidden="true" />
        {b.status}
      </span>
    </button>
  );
}

function Drawer({ b, phone }: { readonly b: MapBox; readonly phone: boolean }) {
  return (
    <aside className="hb-drawer" id="hb-drawer" aria-label={b.title} data-inline={phone || undefined}>
      <span className="hb-lbl">{COLUMN_WORD[b.col]}</span>
      <h2>{b.title}</h2>
      <p>{b.lead}</p>
      {b.issue ? (
        <div className={`hb-issue ${b.tone}`}>
          <b>
            {b.issue.link.charAt(0).toUpperCase()}
            {b.issue.link.slice(1)}
            {b.issue.rest}
          </b>
          <small>{b.issue.detail}</small>
        </div>
      ) : null}
      {b.lines.length ? (
        <ul className="hb-lines">
          {b.lines.map((l, i) => (
            <li key={i} className={l.tone ?? ''}>
              <span>{l.text}</span>
              {l.note ? <small>{l.note}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {b.rooms.length ? (
        <div className="hb-rooms">
          {b.rooms.map((r, i) => (
            <a key={r.href} className={`btn sm${i === 0 ? ' primary' : ''}`} href={r.href}>
              {r.label}
            </a>
          ))}
        </div>
      ) : null}
    </aside>
  );
}

/** A wire as drawn: a curve from the right edge of one box to the left edge of the next column's. */
interface Drawn {
  readonly key: string;
  readonly d: string;
  readonly w: number;
  readonly says: string;
  readonly a: readonly [number, number];
  readonly z: readonly [number, number];
}

/** The box on the map, by its id. */
const boxEl = (map: HTMLElement, id: BoxId): HTMLElement | null => map.querySelector(`[data-box="${id}"]`);

function measure(map: HTMLElement, wires: readonly Wire[]): Drawn[] {
  const o = map.getBoundingClientRect();
  return wires.flatMap((w) => {
    const A = boxEl(map, w.from)?.getBoundingClientRect();
    const B = boxEl(map, w.to)?.getBoundingClientRect();
    if (!A || !B || !A.width || !B.width) return [];
    const x1 = A.right - o.left;
    const y1 = A.top + A.height / 2 - o.top;
    const x2 = B.left - o.left;
    const y2 = B.top + B.height / 2 - o.top;
    const m = (x1 + x2) / 2;
    return [{ key: `${w.from}-${w.to}`, d: `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`, w: w.weight, says: w.says, a: [x1, y1] as const, z: [x2, y2] as const }];
  });
}

/** The wires over the map, measured from the boxes the map holds, again whenever the map changes size. */
function Wires({ wires }: { readonly wires: readonly Wire[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  useLayoutEffect(() => {
    const map = svg.current?.parentElement;
    if (!map) return;
    const draw = (): void => setDrawn(measure(map, wires));
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const r = new ResizeObserver(draw);
    r.observe(map);
    return () => r.disconnect();
  }, [wires]);
  return (
    <svg className="hb-wires" aria-hidden="true" ref={svg}>
      {drawn.map((x) => (
        <g key={x.key}>
          <title>{x.says}</title>
          <path d={x.d} strokeWidth={x.w} />
          <circle cx={x.a[0]} cy={x.a[1]} r="3.5" />
          <circle cx={x.z[0]} cy={x.z[1]} r="3.5" />
        </g>
      ))}
    </svg>
  );
}

function Headline({ m, pick }: { readonly m: Hub; readonly pick: (id: BoxId) => void }) {
  return (
    <p className="hb-say">
      {m.headline.map((s, i) =>
        'box' in s ? (
          <a
            key={i}
            href={`#box-${s.box}`}
            className={s.tone}
            onClick={(e) => {
              e.preventDefault();
              pick(s.box);
            }}
          >
            {s.text}
          </a>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

/** Sprout, over the map: how many use it, whether it answers, and what is wrong with it. The whole band opens its section. */
function SproutBand({ b }: { readonly b: Hub['sprout'] }) {
  return (
    <a className="hb-sprout" href={b.href}>
      <span>
        <Leaf size={24} />
        {SPROUT_NAME}
        {b.trouble ? <Pill text={b.trouble} tone="bad" /> : null}
      </span>
      {b.on ? (
        <dl>
          {b.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <span>It is off here.</span>
      )}
    </a>
  );
}

function Needs({ m }: { readonly m: Hub }) {
  return (
    <section className="hb-below-s" aria-labelledby="hb-needs">
      <h2 id="hb-needs">Needs an admin</h2>
      <p className="hb-sub">{m.needs.length ? 'Worst first.' : 'Nothing waits on an admin.'}</p>
      {m.needs.length ? (
        <ol className="hb-needs">
          {m.needs.map((x, i) => (
            <li key={i} className={x.tone}>
              <div>
                <b>{x.title}</b>
                <small>{x.detail}</small>
              </div>
              {x.act ? (
                <a className="btn sm" href={x.act.href} title={x.result}>
                  {x.act.label}
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function Changes({ m }: { readonly m: Hub }) {
  return (
    <section className="hb-below-s" aria-labelledby="hb-changes">
      <h2 id="hb-changes">Changed by people</h2>
      <p className="hb-sub">
        This week. What machines did is kept apart.
        {' '}
        <a className="link" href="/admin/changes">
          Every change
        </a>
      </p>
      <ul className="hb-trail">
        {m.changes.map((c, i) => (
          <li key={i}>
            <Time at={c.at}>{c.when}</Time>
            <span>
              <b>
                <PersonName who={c.who} />
              </b>{' '}
              {c.what}
              {c.target ? <> {c.target}</> : null}
            </span>
            {c.undo ? <CallButton label={c.undo.label} method={c.undo.method} url={c.undo.url} confirm={`${c.undo.puts}\n\n${c.undo.label}?`} /> : null}
          </li>
        ))}
        <li className="hb-apart">{m.apart}</li>
      </ul>
    </section>
  );
}

export function HubView({ view: m }: { readonly view: Hub }) {
  const phone = usePhone();
  const [open, setOpen] = useState<BoxId>(() => first(m.boxes));
  const map = useRef<HTMLDivElement>(null);
  const pick = (id: BoxId): void => {
    setOpen(id);
    if (map.current) boxEl(map.current, id)?.scrollIntoView?.({ block: 'nearest' });
  };
  const box = m.boxes.find((b) => b.id === open) ?? m.boxes[0]!;
  const col = (c: Column): ReactNode =>
    m.boxes
      .filter((b) => b.col === c)
      .map((b) => (
        <div key={b.id} className="hb-cell">
          <Node b={b} open={b.id === open} pick={pick} />
          {phone && b.id === open ? <Drawer b={b} phone /> : null}
        </div>
      ));
  return (
    <div className="hb-page">
      <PageHeader
        tile={{ form: 'icon', icon: 'overview' }}
        title="Control room"
        sub={[
          <>
            as of{' '}
            <Time at={m.at}>{new Date(m.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</Time>
          </>,
        ]}
        {...(m.head.length
          ? {
              actions: (
                <nav className="hb-head-rooms" aria-label="Hub rooms">
                  {m.head.map((r) => (
                    <a key={r.href} className="btn sm" href={r.href}>
                      {r.label}
                    </a>
                  ))}
                </nav>
              ),
            }
          : {})}
      />
      <Headline m={m} pick={pick} />
      <SproutBand b={m.sprout} />
      <div className="hb-room">
        <div className="hb-map" ref={map}>
          {phone ? null : <Wires wires={m.wires} />}
          {(['in', 'hub', 'out'] as const).map((c) => (
            <div key={c} className="hb-col" role="group" aria-label={COLUMN_WORD[c]}>
              <span className="hb-lbl">{COLUMN_WORD[c]}</span>
              {col(c)}
            </div>
          ))}
          <div className="hb-band" role="group" aria-label={COLUMN_WORD.band}>
            <span className="hb-lbl">{COLUMN_WORD.band}</span>
            {col('band')}
          </div>
        </div>
        {phone ? null : <Drawer b={box} phone={false} />}
      </div>
      <div className="hb-below">
        <Needs m={m} />
        <Changes m={m} />
      </div>
    </div>
  );
}
