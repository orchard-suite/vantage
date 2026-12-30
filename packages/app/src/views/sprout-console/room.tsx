/**
 * The pictures of the Running now page (VANW-7614): each node as a case with
 * its boxes stacked in it, memory on the left and CPU on the right, who is in
 * each box, the day under the room there was, and people's own computers.
 * Every size is the hub's, as a share; a box and its row light up together.
 */
import { createContext, use, useState, type CSSProperties, type ReactNode } from 'react';
import type { Part } from '../../../../hub/src/web/sprout-console/blocks.ts';
import type { Brick, DayStep, Gauge, Rack, Stretch } from '../../../../hub/src/web/sprout-console/blocks-room.ts';
import { Pill } from './acts.tsx';

type P<K extends Part['kind']> = Extract<Part, { kind: K }>;

/** The box the pointer is on, in its picture or in the table. */
const Hot = createContext<{ readonly on: string | null; readonly set: (id: string | null) => void }>({ on: null, set: () => undefined });
export function HotBoxes({ children }: { readonly children: ReactNode }) {
  const [on, set] = useState<string | null>(null);
  return <Hot value={{ on, set }}>{children}</Hot>;
}

function GaugeLine({ g }: { readonly g: Gauge }) {
  return (
    <div className="rn-gauge">
      <span>{g.label}</span>
      <span className="scn-meter">
        <i className={g.tone ?? 'plain'} style={{ width: `${g.pct}%` }} />
      </span>
      <span>{g.says}</span>
    </div>
  );
}

/** Where the memory side ends and the CPU side starts, across a case 100 wide. */
const LEFT = 64;
const RIGHT = 74;
/** One box across both sides: a slab of memory joined to its slab of CPU. */
const slab = ([m0, m1]: Stretch, [c0, c1]: Stretch): string => `0,${100 - m1} ${LEFT},${100 - m1} ${RIGHT},${100 - c1} 100,${100 - c1} 100,${100 - c0} ${RIGHT},${100 - c0} ${LEFT},${100 - m0} 0,${100 - m0}`;
const stands = ([from, to]: Stretch): CSSProperties => ({ bottom: `${from}%`, height: `${to - from}%` });

function BrickShape({ b }: { readonly b: Brick }) {
  const { on, set } = use(Hot);
  const over = b.over === undefined ? undefined : 100 - b.over;
  return (
    <g className={`${b.fill}${b.warm ? ' warm' : ''}${b.id && on === b.id ? ' hot' : ''}`} data-tip={b.tip} {...(b.id ? { onPointerEnter: () => set(b.id!), onPointerLeave: () => set(null) } : {})}>
      <polygon className="keep" points={slab(b.memory, b.cpu)} />
      {b.used ? (
        <>
          <rect className="use" x={0} y={100 - b.memory[1]} width={LEFT * b.used.memory} height={b.memory[1] - b.memory[0]} />
          <rect className="use" x={RIGHT} y={100 - b.cpu[1]} width={(100 - RIGHT) * b.used.cpu} height={b.cpu[1] - b.cpu[0]} />
        </>
      ) : null}
      {over === undefined ? null : <line className="over" x1={0} x2={LEFT} y1={over} y2={over} />}
    </g>
  );
}

/** What a box borrows, over whatever stands there: it is drawn after every box. */
function LentShape({ b, at: [from, to] }: { readonly b: Brick; readonly at: Stretch }) {
  const { set } = use(Hot);
  return <rect className={`lent ${b.fill}`} data-tip={b.tip} x={RIGHT} y={100 - to} width={100 - RIGHT} height={to - from} {...(b.id ? { onPointerEnter: () => set(b.id!), onPointerLeave: () => set(null) } : {})} />;
}

const BrickWords = ({ b }: { readonly b: Brick }) => (
  <>
    {b.label ? (
      <span className={`rn-lb${b.tall && b.fill !== 'system' ? ' tall' : ''}${b.over === undefined ? '' : ' over'}`} style={stands(b.memory)}>
        <b>{b.label}</b>
        {b.small ? <em>{b.small}</em> : null}
      </span>
    ) : null}
    {b.cores ? (
      <span className={`rn-lb cpu${b.coresSmall ? ' tall' : ''}`} style={stands(b.cpu)}>
        <b>{b.cores}</b>
        {b.coresSmall ? <em>{b.coresSmall}</em> : null}
      </span>
    ) : null}
    {b.lent ? (
      <span className={`rn-lb cpu tall lent ${b.fill}`} style={stands(b.lent.at)}>
        {b.lent.label ? <b>{b.lent.label}</b> : null}
        {b.lent.small ? <em>{b.lent.small}</em> : null}
      </span>
    ) : null}
  </>
);

const RackView = ({ r }: { readonly r: Rack }) => (
  <article className={`rn-rack${r.ghost ? ' ghost' : ''}`} aria-label={r.title}>
    <header>
      <h3>{r.title}</h3>
      {r.pill ? <Pill {...r.pill} /> : null}
    </header>
    {r.ghost ? (
      <p className="rn-lead">
        <b>{r.ghost.lead}</b>
      </p>
    ) : (
      r.gauges.map((g) => <GaugeLine key={g.label} g={g} />)
    )}
    <div className="rn-heads">
      <span>{r.heads[0]}</span>
      <span>{r.heads[1]}</span>
    </div>
    <div className="rn-case">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={r.bricks.length ? r.bricks.map((b) => b.tip).join('. ') : 'Nothing on it yet'}>
        {r.bricks.map((b, i) => (
          <BrickShape key={b.id ?? `${b.fill}:${i}`} b={b} />
        ))}
        {r.bricks.map((b, i) => (b.lent ? <LentShape key={b.id ?? `${b.fill}:${i}`} b={b} at={b.lent.at} /> : null))}
      </svg>
      {r.bricks.map((b, i) => (
        <BrickWords key={b.id ?? `${b.fill}:${i}`} b={b} />
      ))}
      {r.free ? (
        <span className="rn-lb free" style={stands([r.free.at[0], 100])}>
          <b>{r.free.memory}</b>
        </span>
      ) : null}
      {r.free?.cpu ? (
        <span className="rn-lb cpu tall free" style={stands([r.free.at[1], 100])}>
          <b>{r.free.cpu}</b>
          {r.free.cpuSmall ? <em>{r.free.cpuSmall}</em> : null}
        </span>
      ) : null}
      {r.ghost && !r.bricks.length ? <span className="rn-none">Not there yet</span> : null}
    </div>
    {r.strong || r.says ? (
      <p>
        {r.strong ? <b>{r.strong}</b> : null} {r.says}
      </p>
    ) : null}
  </article>
);

export const Racks = ({ p }: { readonly p: P<'racks'> }) => (
  <>
    <div className="rn-racks">
      {p.racks.map((r) => (
        <RackView key={r.id} r={r} />
      ))}
    </div>
    <div className="scn-legend in">
      <span>
        <i className="chat" />
        Sprout chat
      </span>
      <span>
        <i className="builder" />
        Builder
      </span>
      <span>
        <i className="job" />
        Job
      </span>
      <span>
        <i className="solid" />
        In use
      </span>
      <span>
        <i className="pale" />
        Kept for it
      </span>
      <span>
        <i className="lent" />
        Borrowed, over what it keeps
      </span>
      <span>
        <i className="dash" />
        Warm, nobody in it yet
      </span>
    </div>
  </>
);

export function Boxes({ p }: { readonly p: P<'boxes'> }) {
  const { on, set } = use(Hot);
  return (
    <div className="scn-scroll">
      <table className="rn-boxes">
        <thead>
          <tr>
            <th scope="col">Who</th>
            <th scope="col">Node</th>
            <th scope="col" className="n">
              Running for
            </th>
            <th scope="col">Agent memory</th>
            <th scope="col" className="n">
              Highest so far
            </th>
            <th scope="col" className="n">
              CPU
            </th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.id} className={on === r.id ? 'hot' : undefined} onPointerEnter={() => set(r.id)} onPointerLeave={() => set(null)}>
              <td>
                <b>
                  <i className={`rn-dot ${r.fill}`} aria-hidden="true" />
                  {r.who}
                </b>
                <small>
                  {r.what}
                  {r.item ? (
                    <>
                      : <a href={r.item.href}>{r.item.text}</a>
                    </>
                  ) : null}
                </small>
              </td>
              <td>{r.node}</td>
              <td className="n">{r.ran}</td>
              <td>
                <span className="rn-use">
                  <span className="scn-meter">
                    <i className={r.memory.tone ?? r.fill} style={{ width: `${r.memory.pct}%` }} />
                  </span>
                  <span>{r.memory.says}</span>
                </span>
                {r.pill ? (
                  <small>
                    <Pill {...r.pill} />
                  </small>
                ) : null}
              </td>
              <td className="n">{r.top}</td>
              <td className="n">
                {r.cpu}
                {r.cpuSays ? <small>{r.cpuSays}</small> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One band of the day as steps, over the band under it. */
function band(steps: readonly DayStep[], from: (s: DayStep) => number, to: (s: DayStep) => number): string {
  const x = (i: number): number => (i / steps.length) * 100;
  const up = steps.map((s, i) => `${x(i)},${100 - to(s)} ${x(i + 1)},${100 - to(s)}`);
  const down = steps.map((s, i) => `${x(i + 1)},${100 - from(s)} ${x(i)},${100 - from(s)}`).reverse();
  return [...up, ...down].join(' ');
}

/** Shares of the picture a label takes, on a page's width and on a phone's. */
const LABEL = 12;
const LABEL_PHONE = 25;
/** How a label with this much room to its right is drawn: always, on a wide page only, or not at all, since its step still says it. */
const shown = (room: number): string | undefined => (room < LABEL ? undefined : room < LABEL_PHONE ? ' rn-tight' : '');

export function RoomDay({ p }: { readonly p: P<'room-day'> }) {
  const { steps, most } = p;
  const wide = 100 / steps.length;
  const marks = steps.flatMap((s, i) => (s.mark ? [{ says: s.mark, at: i * wide, top: 100 - (s.room ?? 0) }] : []));
  const mostShown = most ? shown(marks.find((m) => m.top <= 100 - most.at + 1)?.at ?? 100) : undefined;
  // The line breaks where the host said nothing.
  const lines = steps.reduce<string[][]>((all, s, i) => {
    if (s.room === undefined) return [...all, []];
    all.at(-1)!.push(`${i * wide},${100 - s.room} ${(i + 1) * wide},${100 - s.room}`);
    return all;
  }, [[]]);
  return (
    <>
      <div className="rn-day">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="CPU kept by boxes today, under the room the nodes gave">
          {most ? <line className="most" x1={0} x2={100} y1={100 - most.at} y2={100 - most.at} /> : null}
          <polygon className="builder" points={band(steps, () => 0, (s) => s.builders)} />
          <polygon className="chat" points={band(steps, (s) => s.builders, (s) => s.builders + s.chats)} />
          <polygon className="spare" points={band(steps, (s) => s.builders + s.chats, (s) => s.builders + s.chats + s.warm)} />
          {lines.map((l, i) => (l.length ? <polyline key={i} className="room" points={l.join(' ')} /> : null))}
          {steps.map((s, i) => (
            <rect key={i} className="hit" x={i * wide} y={0} width={wide} height={100} data-tip={s.says} />
          ))}
        </svg>
        {most && mostShown !== undefined ? (
          <span className={`rn-most${mostShown}`} style={{ top: `${100 - most.at}%` }}>
            {most.says}
          </span>
        ) : null}
        {marks.map((m, i) => {
          // The last one turns to the left where the picture ends.
          const last = i === marks.length - 1;
          const how = last ? (100 - m.at < LABEL_PHONE ? ' end' : '') : shown(marks[i + 1]!.at - m.at);
          return how === undefined ? null : (
            <span key={m.at} className={`rn-mark${how}`} style={{ top: `${m.top}%`, ...(how === ' end' ? { right: `${100 - m.at}%` } : { left: `${m.at}%` }) }}>
              {m.says}
            </span>
          );
        })}
      </div>
      <div className="rn-axis" aria-hidden="true">
        <span>{p.from}</span>
        <span>{p.to}</span>
      </div>
      <div className="scn-legend in">
        <span>
          <i className="line" />
          Room on the nodes
        </span>
        <span>
          <i className="builder" />
          Builders
        </span>
        <span>
          <i className="chat" />
          Chats and jobs
        </span>
        <span>
          <i className="pale" />
          Warm boxes
        </span>
      </div>
    </>
  );
}

export const Computers = ({ p }: { readonly p: P<'computers'> }) => (
  <div className="rn-owns">
    {p.computers.map((c) => (
      <article key={`${c.who}:${c.name}`} className="rn-own">
        <header>
          <h3>{c.name}</h3>
          {c.pill ? <Pill {...c.pill} /> : null}
        </header>
        <small>{c.who}</small>
        {c.says ? <p>{c.says}</p> : c.gauges.map((g) => <GaugeLine key={g.label} g={g} />)}
        <small>{c.heard}</small>
      </article>
    ))}
  </div>
);
