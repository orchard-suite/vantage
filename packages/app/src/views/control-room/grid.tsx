/** Who has what: teams that open into people, with tools, spaces, or the month's days across, and what each used, spent, and failed at the end of its own row, in view however far the columns before them scroll. */
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Apart, PaneModel, PanePerson, PaneTeam } from '../../../../hub/src/web/admin-pane/shape.ts';
import type { Across, Scope } from '../../../../hub/src/web/admin-pane/paths.ts';
import { Mk, MARK_SAYS } from './bits.tsx';
import { active, byTeam, fails, lastSaid, markOf, money, ordered, scoped, sum, untold, used, type Mark, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';

export type Go = (to: { readonly [K in keyof Scope]?: Scope[K] | undefined }) => void;

const ACROSS: readonly (readonly [Across, string])[] = [['tools', 'Tools'], ['spaces', 'Spaces'], ['days', 'Money by day']];
const ROLE = { owner: 'Owns', edit: 'Edit', read: 'Read' } as const;
/** How many of a team show before the rest is asked for. */
const FIRST = 10;
/** The day's dollars that fill a square, for a team and for one person. */
const FULL = { team: 40, person: 12 } as const;
const APART = '~apart';
/** How far right each letter of a leaning column name reaches, in pixels. */
const LEAN = 4.4;

const mix = (v: number, most: number): string => `color-mix(in srgb,var(--accent) ${Math.min(100, Math.round(22 + 78 * Math.sqrt(v / most)))}%,var(--panel))`;
const STRIPES = 'repeating-linear-gradient(135deg,var(--bad-fill) 0 2px,var(--panel) 2px 5px)';
const SEEN = 'var(--path-violet)';
/** Blue from the bottom up is the part that was told to the hub, violet the part only their computer reported, stripes what nobody did. */
function Day({ rows, day, most }: { readonly rows: readonly Pick<Apart, 'spend' | 'rep' | 'seen'>[]; readonly day: number; readonly most: number }) {
  const at = (of: (r: (typeof rows)[number]) => readonly number[] | undefined): number => sum(rows.map((r) => of(r)?.[day] ?? 0));
  const [v, r, c] = [at((x) => x.spend), at((x) => x.rep), at((x) => x.seen)];
  if (!v) return <span className="dy" title="Nothing used" />;
  const k = Math.round(Math.min(1, r / v) * 100);
  const n = Math.round(Math.min(1, (r + c) / v) * 100);
  return <span className="dy" title={`${money(v)}, ${money(r)} reported${c ? `, ${money(c)} by their computer alone` : ''}`} style={{ background: `linear-gradient(to top,${mix(v, most)} ${k}%,${n > k ? `${SEEN} ${k}% ${n}%,` : ''}transparent ${n}%),${STRIPES}` }} />;
}

interface Col {
  readonly id: string;
  readonly name: string;
  readonly day?: number;
}
const colsOf = (m: PaneModel, across: Across): readonly Col[] => (across === 'tools' ? m.tools : across === 'spaces' ? m.spaces : m.days.map((name, day) => ({ id: String(day), name, day })));

/** A team's cell: how many of them, and how many of those used it. */
function Count({ n, of, solid, bad }: { readonly n: number; readonly of: number; readonly solid: number; readonly bad?: number }) {
  if (!n) return <Mk is="none" />;
  const w = (v: number): CSSProperties => ({ width: `${(v / of) * 100}%` });
  return (
    <>
      <span className="cn">{n}</span>
      <span className="hbar">
        <i style={w(n)} />
        <u style={w(solid)} />
        {bad ? <s style={{ width: `${Math.max(12, (bad / of) * 100)}%` }} /> : null}
      </span>
    </>
  );
}

function TeamCell({ people, col, across }: { readonly people: readonly PanePerson[]; readonly col: Col; readonly across: Across }) {
  if (col.day !== undefined) return <Day rows={people} day={col.day} most={FULL.team} />;
  if (across === 'spaces') {
    const open = people.filter((p) => p.spaces[col.id]);
    return <Count n={open.length} of={people.length} solid={open.filter((p) => p.spaces[col.id] !== 'read').length} />;
  }
  const marks = people.map((p) => markOf(p, col.id));
  const held = people.filter((p) => p.hold[col.id]);
  return <Count n={held.length} of={people.length} solid={held.filter((p) => p.hold[col.id]![0]).length} bad={marks.filter((k) => k === 'fail').length} />;
}

function PersonCell({ p, col, across }: { readonly p: PanePerson; readonly col: Col; readonly across: Across }) {
  if (col.day !== undefined) return <Day rows={[p]} day={col.day} most={FULL.person} />;
  if (across === 'spaces') {
    const r = p.spaces[col.id];
    return r ? <span className={`rl ${r}`}>{ROLE[r]}</span> : <Mk is="none" />;
  }
  return <Mk is={markOf(p, col.id)} />;
}
const cellSays = (p: PanePerson, col: Col, across: Across): string => `${p.name}, ${col.name}: ${col.day !== undefined ? money(p.spend[col.day] ?? 0) : across === 'spaces' ? (p.spaces[col.id] ? ROLE[p.spaces[col.id]!] : 'no access') : MARK_SAYS[markOf(p, col.id)]}`;

/** What a row's people used and cost, in the same place on every row. */
function Tail({ people, apart = [], one, use }: { readonly people: readonly PanePerson[]; readonly apart?: readonly Apart[]; readonly one?: PanePerson; readonly use: boolean }) {
  const all = [...people, ...apart];
  const lost = sum(all.map(untold));
  const failed = sum(people.map(fails));
  return (
    <>
      {use ? (
        <td className="bt u">
          {one ? <span className={one.invited || one.left ? 'warn' : undefined}>{lastSaid(one)}</span> : people.length ? <>{people.filter(active).length} <span className="mut">of {people.length}</span></> : null}
        </td>
      ) : null}
      <td className="bt s">{money(sum(all.map(used)))}</td>
      <td className={`bt l ${lost >= 1 ? 'bad' : 'mut'}`}>{lost >= 1 ? money(lost) : '0'}</td>
      {use ? <td className={`bt f${failed ? '' : ' mut'}`}>{people.length ? failed.toLocaleString('en-US') : null}</td> : null}
    </>
  );
}

const LEGEND: readonly Mark[] = ['use', 'idle', 'held', 'fail', 'gap'];
function Legend({ x, across }: { readonly x: Shown; readonly across: Across }) {
  if (across === 'days')
    return (
      <div className="legend">
        <span><i className="dy" style={{ background: 'var(--accent)' }} />used and reported</span>
        {x.m.computers ? <span><i className="dy" style={{ background: SEEN }} />only their computer reported it</span> : null}
        <span><i className="dy" style={{ background: STRIPES }} />used, not reported</span>
      </div>
    );
  if (across === 'spaces')
    return (
      <div className="legend">
        <span><Mk is="use" />can edit or owns</span>
        <span><Mk is="held" />can read</span>
      </div>
    );
  const [counts, blind] = [x.people.some((p) => Object.values(p.hold).some(([n]) => n !== null)), x.people.some((p) => Object.values(p.hold).some(([n]) => n === null))];
  return (
    <div className="legend">
      {LEGEND.filter((k) => (k === 'held' ? blind : k === 'gap' || counts)).map((k) => (
        <span key={k}>
          <Mk is={k} />
          {MARK_SAYS[k]}
        </span>
      ))}
    </div>
  );
}

const Chevron = ({ open, label, onPress }: { readonly open: boolean; readonly label: string; readonly onPress: () => void }) => (
  <button type="button" className="chev" aria-expanded={open} aria-label={label} onClick={onPress}>
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M6 4l4 4-4 4" />
    </svg>
  </button>
);

const toggled = (set: ReadonlySet<string>, id: string): ReadonlySet<string> => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

export function Grid({ x, go }: { readonly x: Shown; readonly go: Go }) {
  const { m, s, people } = x;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const across = s.across ?? 'tools';
  const cols = colsOf(m, across);
  const use = !m.everybody;
  // The last name leans past its own column: room for it before the numbers, which cover what scrolls under them.
  const last = cols.at(-1);
  const lean = last && last.day === undefined ? Math.max(0, Math.round(last.name.length * LEAN) - 14) : 0;
  const room = lean ? <td className="lean" /> : null;
  const lit = (id: string): string | undefined => ((across === 'tools' && s.tool === id) || (across === 'spaces' && s.space === id) ? 'on' : undefined);
  const press = (id: string): void => (across === 'tools' ? go({ tool: s.tool === id ? undefined : id }) : go({ space: s.space === id ? undefined : id }));
  const inset = s.team !== undefined ? 'who in' : 'who';

  const person = (p: PanePerson): ReactNode => (
    <tr key={p.id} className="p">
      <th scope="row" className="nm">
        <div>
          <button type="button" className={inset} onClick={() => go({ sheet: `person:${p.id}` })}>
            {p.name}
          </button>
        </div>
      </th>
      {cols.map((c) => (
        <td key={c.id} className={lit(c.id)}>
          <button type="button" className="c" tabIndex={-1} aria-label={cellSays(p, c, across)} onClick={() => go({ sheet: `person:${p.id}` })}>
            <PersonCell p={p} col={c} across={across} />
          </button>
        </td>
      ))}
      {room}
      <Tail people={[p]} one={p} use={use} />
    </tr>
  );

  const team = ({ team: t, people: mine }: { readonly team: PaneTeam; readonly people: readonly PanePerson[] }): ReactNode[] => {
    const alone = s.team !== undefined || !!s.person;
    const shows = !!s.list || alone || open.has(t.id);
    const rows = shows ? ordered(mine, across === 'tools') : [];
    const cut = whole.has(t.id) ? rows.length : FIRST;
    return [
      alone ? null : (
        <tr key={t.id}>
          <th scope="row" className="nm">
            <div>
              <Chevron open={shows} label={`Show the people of ${t.name}`} onPress={() => setOpen(toggled(open, t.id))} />
              <button type="button" className="who" onClick={() => go({ team: t.id, person: undefined })}>
                {t.name} <small>{mine.length}</small>
              </button>
            </div>
          </th>
          {cols.map((c) => (
            <td key={c.id} className={lit(c.id)}>
              <TeamCell people={mine} col={c} across={across} />
            </td>
          ))}
          {room}
          <Tail people={mine} use={use} />
        </tr>
      ),
      ...rows.slice(0, cut).map(person),
      rows.length > cut ? (
        <tr key={`${t.id}+`} className="p">
          <th scope="row" className="nm">
            <div>
              <button type="button" className={`${inset} lnk`} onClick={() => setWhole(toggled(whole, t.id))}>
                Show {rows.length - cut} more
              </button>
            </div>
          </th>
          <td colSpan={cols.length + (lean ? 1 : 0)} />
          <td className="bt rest" colSpan={use ? 4 : 2} />
        </tr>
      ) : null,
    ];
  };

  /** Money no person stands for, so the rows add up to the whole. */
  const apart = (): ReactNode[] => {
    if (!x.apart.length) return [];
    const shows = open.has(APART);
    const day = (list: readonly Apart[], most: number, c: Col): ReactNode => (c.day === undefined ? <Mk is="none" /> : <Day rows={list} day={c.day} most={most} />);
    return [
      <tr key={APART}>
        <th scope="row" className="nm">
          <div>
            <Chevron open={shows} label="Show each app" onPress={() => setOpen(toggled(open, APART))} />
            <button type="button" className="who" onClick={() => setOpen(toggled(open, APART))}>
              Apps, not people <small>{x.apart.length}</small>
            </button>
          </div>
        </th>
        {cols.map((c) => (
          <td key={c.id}>{day(x.apart, FULL.team, c)}</td>
        ))}
        {room}
        <Tail people={[]} apart={x.apart} use={use} />
      </tr>,
      ...(shows
        ? x.apart.map((a) => (
            <tr key={`${APART}${a.name}`} className="p">
              <th scope="row" className="nm">
                <div>
                  <span className="who">{a.name}</span>
                </div>
              </th>
              {cols.map((c) => (
                <td key={c.id}>{day([a], FULL.person, c)}</td>
              ))}
              {room}
              <Tail people={[]} apart={[a]} use={use} />
            </tr>
          ))
        : []),
    ];
  };

  return (
    <>
      <div className="gridhead">
        <h2>Who has what</h2>
        <div className="seg" role="group" aria-label="What the columns are">
          {ACROSS.map(([k, name]) => (
            <button key={k} type="button" aria-pressed={across === k} onClick={() => go({ across: k })}>
              {name}
            </button>
          ))}
        </div>
        <Legend x={x} across={across} />
      </div>
      <div className="scr" tabIndex={0} role="region" aria-label="People and what they hold">
        <table className={`g${across === 'days' ? ' d' : ''}${use ? '' : ' few'}`}>
          <thead>
            <tr>
              <th className="nm">Team or person</th>
              {cols.map((c) =>
                c.day !== undefined ? (
                  <th key={c.id} className="day" aria-label={c.name}>
                    {c.day % 5 === 0 || c.day === cols.length - 1 ? c.day + 1 : null}
                  </th>
                ) : (
                  <th key={c.id} className={lit(c.id)}>
                    <button type="button" aria-pressed={!!lit(c.id)} onClick={() => press(c.id)}>
                      {c.name}
                    </button>
                  </th>
                ),
              )}
              {lean ? <th className="lean" aria-hidden style={{ width: lean, minWidth: lean }} /> : null}
              {use ? <th className="bt u">Used AI</th> : null}
              <th className="bt s">Spent</th>
              <th className="bt l">Not reported</th>
              {use ? <th className="bt f">Failed calls</th> : null}
            </tr>
          </thead>
          <tbody>
            {byTeam(x).flatMap(team)}
            {apart()}
          </tbody>
          <tfoot>
            <tr>
              <td className="nm">{scoped(s) ? 'These people' : 'Everyone'}</td>
              {cols.map((c) => (
                <td key={c.id} className={lit(c.id)}>
                  <span className="cn">{c.day !== undefined ? null : across === 'tools' ? people.filter((p) => p.hold[c.id]).length : people.filter((p) => p.spaces[c.id]).length}</span>
                </td>
              ))}
              {room}
              <Tail people={people} apart={x.apart} use={use} />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
