/**
 * The plan of Plan servers (VAN-5105): the reader's own numbers, the size to
 * buy and how many, a picture of each server, the cost as people join, and
 * the same as tables. The sums are the hub's (sprout/room/plan.ts), worked
 * out here as the numbers change.
 */
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { askedFirst, because, headline, HOURS_A_MONTH, howMany, planFor, shorts, usd, type Asked, type Plan, type PlanFacts } from '../../../../hub/src/sprout/room/plan.ts';
import { Segmented } from '../../kit/controls.tsx';

const JUMPS = [1, 10, 50, 100] as const;
const MOST_PEOPLE = 500;
/** Servers drawn before the rest is said in words. */
const DRAWN = 24;
/** Points the cost is worked out at, across the picture. */
const POINTS = 30;
const LINES = 4;

/** A number the reader types; what is out of its range waits, and the plan keeps the last good one. */
function Num({ label, unit, value, min, max, step = 1, onChange }: { readonly label: string; readonly unit?: string; readonly value: number; readonly min: number; readonly max: number; readonly step?: number; readonly onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string>();
  return (
    <label className="scn-field">
      <span>{label}</span>
      <span className="scn-num">
        <input
          className="field"
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={typed ?? value}
          onChange={(e) => {
            const n = Number(e.target.value);
            const good = e.target.value !== '' && n >= min && n <= max && (step < 1 || Number.isInteger(n));
            setTyped(good ? undefined : e.target.value);
            if (good) onChange(n);
          }}
          onBlur={() => setTyped(undefined)}
        />
        {unit ? <span>{unit}</span> : null}
      </span>
    </label>
  );
}

function Controls({ f, a, set }: { readonly f: PlanFacts; readonly a: Asked; readonly set: (a: Partial<Asked>) => void }) {
  return (
    <div className="pl-asks">
      <Num label="People" value={a.people} min={1} max={MOST_PEOPLE} onChange={(people) => set({ people })} />
      <div className="scn-field">
        <span>Jump to</span>
        <Segmented label="People, to jump to" options={JUMPS.map((n) => ({ label: String(n), value: String(n), pressed: a.people === n }))} onPick={(n) => set({ people: Number(n) })} />
      </div>
      <label className="scn-field">
        <span>How hard they work</span>
        <select className="field" value={a.how} onChange={(e) => set({ how: e.target.value === 'past' ? 'past' : 'most' })}>
          <option value="most">Everyone at the limit, all day</option>
          <option value="past" disabled={!f.past}>
            {f.past ? `The way people worked, last ${f.past.days === 1 ? 'day' : `${f.past.days} days`}` : 'The way people work (needs a day of use)'}
          </option>
        </select>
      </label>
      <Num label="Builders each, at most" value={a.builders} min={0} max={50} onChange={(builders) => set({ builders })} />
      <Num label="Chats each, at most" value={a.chats} min={0} max={50} onChange={(chats) => set({ chats })} />
      <Num label="Memory kept per builder" unit="GB" value={a.builder.memory} min={0.5} max={256} step={0.1} onChange={(memory) => set({ builder: { ...a.builder, memory } })} />
      <Num label="CPU kept per builder" unit="cores" value={a.builder.cpu} min={0.1} max={64} step={0.1} onChange={(cpu) => set({ builder: { ...a.builder, cpu } })} />
    </div>
  );
}

/** Each server to buy as a small case: a filled place is a builder, warm ones too. */
function Cases({ p, warm }: { readonly p: Plan; readonly warm: number }) {
  if (!p.pick) return null;
  const { top, each } = p.pick;
  const across = Math.min(each, each > 5 ? 6 : each);
  const taken = p.builders + warm;
  return (
    <div className="pl-cases" aria-hidden="true">
      {Array.from({ length: Math.min(top, DRAWN) }, (_, i) => (
        <div key={i} className="pl-case" style={{ gridTemplateColumns: `repeat(${across}, 11px)` }}>
          {Array.from({ length: each }, (_, j) => {
            const n = i * each + j;
            return <i key={j} className={n < p.builders ? 'on' : n < taken ? 'warm' : ''} />;
          })}
        </div>
      ))}
      {top > DRAWN ? <span className="scn-quiet">and {top - DRAWN} more</span> : null}
    </div>
  );
}

/** A round step so that four of them pass the highest cost. */
function stepOf(most: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(most, 1) / LINES));
  return ([1, 1.5, 2, 2.5, 3, 4, 5].find((v) => v * mag * LINES >= most) ?? 10) * mag;
}

/** What each size costs a month as people join. */
function Costs({ f, a }: { readonly f: PlanFacts; readonly a: Asked }) {
  const priced = f.servers.flatMap((s, i) => (s.hour === undefined ? [] : [i]));
  const last = Math.max(20, Math.ceil((a.people * 1.5) / 10) * 10);
  const points = useMemo(() => {
    const step = Math.max(1, Math.round(last / POINTS));
    const xs = new Set([a.people, last]);
    for (let x = 1; x <= last; x += step) xs.add(x);
    return [...xs].sort((x, y) => x - y).map((people) => planFor(f, { ...a, people }));
  }, [f, a, last]);
  if (!priced.length) return null;
  const cost = (p: Plan, i: number): number | undefined => {
    const c = p.choices[i];
    return c?.month !== undefined && c.each > 0 && Number.isFinite(c.month) ? c.month : undefined;
  };
  const step = stepOf(Math.max(...points.flatMap((p) => priced.map((i) => cost(p, i) ?? 0))));
  const x = (people: number): number => ((people - 1) / (last - 1)) * 100;
  const y = (v: number): number => 100 - (v / (step * LINES)) * 100;
  const every = Math.ceil(last / 25) * 5;
  const said = (p: Plan): string => [p.asked.people === 1 ? '1 person' : `${p.asked.people} people`, ...priced.map((i) => `${f.servers[i]!.name}: ${((c) => (c === undefined ? 'none fit' : usd(c)))(cost(p, i))}`)].join('\n');
  return (
    <>
      <h3>Cost a month as people join</h3>
      <div className="scn-legend in">
        {priced.map((i) => (
          <span key={i}>
            <i className={`line pl-${i + 1}`} />
            {f.servers[i]!.name} ({f.servers[i]!.cores} cores, {f.servers[i]!.memory} GB)
          </span>
        ))}
      </div>
      <div className="pl-chart">
        <div className="pl-up" aria-hidden="true">
          {Array.from({ length: LINES + 1 }, (_, i) => (
            <span key={i} style={{ top: `${y(i * step)}%` }}>
              {usd(i * step)}
            </span>
          ))}
        </div>
        <div className="pl-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Cost a month of each server size as people join. The tables below say the same for this many people and more.">
            {Array.from({ length: LINES + 1 }, (_, i) => (
              <line key={i} className="grid" x1={0} x2={100} y1={y(i * step)} y2={y(i * step)} />
            ))}
            <line className="here" x1={x(a.people)} x2={x(a.people)} y1={0} y2={100} />
            {priced.map((i) => (
              <polyline
                key={i}
                className={`pl-${i + 1}`}
                points={points.flatMap((p) => {
                  const c = cost(p, i);
                  return c === undefined ? [] : [`${x(p.asked.people)},${y(c)}`];
                }).join(' ')}
              />
            ))}
          </svg>
          {points.map((p, i) => {
            const [before, after] = [points[i - 1], points[i + 1]];
            const at = x(p.asked.people);
            const from = before ? (x(before.asked.people) + at) / 2 : 0;
            const to = after ? (at + x(after.asked.people)) / 2 : 100;
            return <span key={p.asked.people} className="pl-hit" style={{ left: `${from}%`, width: `${to - from}%`, ['--at' as string]: `${((at - from) / (to - from)) * 100}%` }} data-tip={said(p)} />;
          })}
        </div>
        <div className="pl-along" aria-hidden="true">
          {Array.from({ length: Math.floor(last / every) }, (_, i) => (i + 1) * every).map((n) => (
            <span key={n} style={{ left: `${x(n)}%` }}>
              {n}
            </span>
          ))}
        </div>
        <p>People</p>
      </div>
    </>
  );
}

const Table = ({ head, rows, on }: { readonly head: readonly string[]; readonly rows: readonly (readonly ReactNode[])[]; /** The row that is the pick. */ readonly on?: number }) => (
  <div className="scn-scroll">
    <table>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} scope="col" className={i ? 'n' : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={i === on ? 'pl-pick' : undefined}>
            {r.map((c, k) => (
              <td key={k} className={k ? 'n' : undefined}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export function PlanPart({ f }: { readonly f: PlanFacts }) {
  const [asked, setAsked] = useState(() => askedFirst(f));
  // Typing stays quick while the sums for every point of the picture catch up.
  const a = useDeferredValue(asked);
  const p = useMemo(() => planFor(f, a), [f, a]);
  const more = useMemo(() => [0, 5, 20].map((n) => planFor(f, { ...a, people: a.people + n })), [f, a]);
  const short = shorts(f, p);
  const people = a.people === 1 ? '1 person' : `${a.people} people`;
  return (
    <div className="pl">
      <Controls f={f} a={asked} set={(x) => setAsked((was) => ({ ...was, ...x }))} />
      <div aria-live="polite">
        <p className="pl-buy">{headline(p)}</p>
        <p className="pl-why">{because(p)}</p>
      </div>
      {short.map((s) => (
        <p key={s.text} className="scn-note warn">
          {s.text}
          {s.href ? (
            <>
              {' '}
              <a href={s.href}>Change it</a>
            </>
          ) : null}
        </p>
      ))}
      <Cases p={p} warm={p.warmBuilders} />
      <Costs f={f} a={a} />
      <h3>Every size, for {people}</h3>
      <Table
        head={['Server', 'Builders each holds', 'Servers', 'Cost a month', 'Per builder place']}
        rows={p.choices.map((c) => [`${c.server.name}${c === p.pick ? ' (pick)' : ''}`, c.each || 'None fit', c.each ? howMany(c) : '', c.each && c.month !== undefined ? usd(c.month) : c.each ? 'No price' : '', c.each && c.server.hour !== undefined ? usd((c.server.hour * HOURS_A_MONTH) / c.each) : ''])}
        on={p.choices.findIndex((c) => c === p.pick)}
      />
      <h3>If more people join</h3>
      <Table
        head={['People', 'Buy', 'Builders at the peak', 'Cost a month']}
        rows={more.map((m, i) => [`${m.asked.people}${i ? ` (+${m.asked.people - a.people})` : ' (now)'}`, m.pick ? `${m.pick.top} × ${m.pick.server.name}` : 'None fit', m.builders, m.pick?.month === undefined ? 'No price' : usd(m.pick.month)])}
      />
    </div>
  );
}
