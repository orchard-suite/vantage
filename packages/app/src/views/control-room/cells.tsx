/** The columns of the Control room's grid, and what each holds: of one person, of an app, of everybody under a heading, and in its colour key. */
import type { ReactNode } from 'react';
import type { GridColumn } from '@orchard-suite/ui';
import type { Apart, PaneModel, PanePerson } from '../../../../hub/src/web/admin-pane/shape.ts';
import { deptPath, fails, kin, lastSaid, leftOut, markOf, money, nameOf, pl, showsUse, sum, untold, used, usedLately, type Mark, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { callsIn, failedIn } from '../../../../hub/src/web/admin-pane/trend.ts';
import type { Across, GroupBy } from '../../../../hub/src/web/admin-pane/paths.ts';
import { DAY, SPACE, TOOL, type Fixed } from '../../../../hub/src/web/admin-pane/rows.ts';
import { markSays } from './bits.tsx';

/** A column: one of the grid's own, or a tool, a space, a day of the month, or a source of instructions by its id. */
export interface Col extends GridColumn {
  readonly name: string;
  readonly of: Fixed | 'tool' | 'space' | 'day' | 'source';
  /** The tool's, the space's, or the source's own id. */
  readonly ref: string;
  /** Which day of the month, from 0. */
  readonly day: number;
}

const ROLE = { owner: 'Owns', edit: 'Edit', read: 'Read' } as const;
/** The day's dollars that fill a square, for a heading and for one person. */
const FULL = { many: 40, one: 12 } as const;
/** About how wide a letter of a name and a digit of a count are, and what stands beside each, in pixels. */
const LETTER = 6.9;
const DIGIT = 7.3;
const HEAD_PAD = 19;
const LEAST = 62;

const count = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString('en-US'));
/** How many of its calls failed for them in two weeks. */
const failSaid = (p: Pick<PanePerson, 'trend'>, id: string): string => `${failedIn(p.trend?.[id] ?? [])}/${callsIn(p.trend?.[id] ?? [])}`;

/** The narrowest a name stands on two lines: as wide as the longer half of its best break. */
function twoLines(name: string): number {
  const w = name.split(' ');
  return Math.min(...w.map((_, i) => Math.max(w.slice(0, i + 1).join(' ').length, w.slice(i + 1).join(' ').length)));
}
function toolWidth(name: string, people: readonly PanePerson[], id: string, sorted: boolean): number {
  const cell = (p: PanePerson): number => {
    const k = markOf(p, id);
    return k === 'fail' ? failSaid(p, id).length * DIGIT + 40 : k === 'use' ? count(p.hold[id]![0]!).length * DIGIT + 28 : 0;
  };
  return Math.round(Math.max(LEAST, twoLines(name) * LETTER + HEAD_PAD + (sorted ? 12 : 0), ...people.map(cell)));
}

const usedOf = (people: readonly PanePerson[]): string => `${people.filter(usedLately).length} of ${people.length}`;
const fixed = (of: Fixed, name: string, width: number, end = true): Col => ({ id: of, of, name, width, end, ref: of, day: -1 });

/** The columns, left to right: who, what they use and cost, then a tool, a space, or a day each. */
export function columnsOf(x: Shown, o: { readonly across: Across; readonly by: GroupBy | undefined; readonly narrow: boolean; readonly hidden: ReadonlySet<string>; readonly sort: string }): readonly Col[] {
  const { m, people } = x;
  const use = showsUse(m);
  const across =
    o.across === 'tools'
      ? m.tools.filter((t) => !t.nobody).map((t): Col => ({ id: `${TOOL}${t.id}`, of: 'tool', name: t.name, end: true, ref: t.id, day: -1, width: toolWidth(t.name, people, t.id, o.sort === `${TOOL}${t.id}`) }))
      : o.across === 'spaces'
        ? m.spaces.map((w): Col => ({ id: `${SPACE}${w.id}`, of: 'space', name: w.name, end: true, ref: w.id, day: -1, width: Math.round(Math.max(LEAST, twoLines(w.name) * LETTER + HEAD_PAD + (o.sort === `${SPACE}${w.id}` ? 12 : 0))) }))
        : m.days.map((name, day): Col => ({ id: `${DAY}${day}`, of: 'day', name, end: true, ref: '', day, width: 27 }));
  return [
    { ...fixed('name', 'Person', (o.narrow ? 150 : 214) + (o.by === 'department' && !o.narrow ? 36 : 0), false), pinned: true },
    ...(m.departments.length && o.by !== 'department' ? [fixed('dept', 'Department', 172, false)] : []),
    ...(use ? [fixed('used', 'Used AI', Math.max(76, Math.round(usedOf(people).length * 6.6) + 16))] : []),
    fixed('spent', 'Spent', 70),
    fixed('lost', 'Not reported', 78),
    ...(use ? [fixed('failed', 'Failed calls', 66)] : []),
    ...across.filter((c) => !o.hidden.has(c.id)),
  ];
}

const icon = (d: string): ReactNode => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
export const YES = icon('M2.2 6.5l2.6 2.6 5-5.8');
export const NO = icon('M2.5 2.5l7 7M9.5 2.5l-7 7');

/** What a person holds of a tool: a check and how many times, a cross where it fails for them, a plus where they miss it. */
function Hold({ is, h = [null, 0], failed }: { readonly is: Mark; readonly h?: readonly [number | null, number]; readonly failed?: string }) {
  if (is === 'none') return null;
  if (is === 'gap') return <span className="m g">+</span>;
  if (is === 'fail') return <span className="m f">{NO}{failed}</span>;
  return <span className={is === 'use' ? 'm' : 'm o'}>{YES}{is === 'held' ? null : count(h[0] ?? 0)}</span>;
}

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

const Faint = ({ on = true, children }: { readonly on?: boolean; readonly children: ReactNode }) => (on ? <span className="z">{children}</span> : <>{children}</>);
const Lost = ({ v }: { readonly v: number }) => (v >= 1 ? <span className="bad">{money(v)}</span> : <Faint>0</Faint>);
const Spent = ({ v }: { readonly v: number }) => <Faint on={v < 0.005}>{money(v)}</Faint>;

/** The columns that say a number about one person. */
const NUMBERS: ReadonlySet<Col['of']> = new Set(['used', 'spent', 'lost', 'failed', 'day']);

/** The last column before the tools carries the rule that parts them. */
const parts = (m: PaneModel, c: Col): boolean => c.of === (showsUse(m) ? 'failed' : 'lost');
const Edge = ({ m, c, children }: { readonly m: PaneModel; readonly c: Col; readonly children: ReactNode }) => (parts(m, c) ? <span className="edge">{children}</span> : <>{children}</>);

export function PersonCell({ m, p, c, indent, onOpen, onDept }: { readonly m: PaneModel; readonly p: PanePerson; readonly c: Col; readonly indent: number; readonly onOpen: () => void; readonly onDept: (id: string) => void }): ReactNode {
  if (c.of === 'name')
    return (
      <>
        <button type="button" className="who" style={{ marginLeft: indent }} onClick={onOpen}>
          {p.name}
        </button>
        {p.left ? <span className="tag">Left</span> : null}
      </>
    );
  if (c.of === 'dept')
    return p.depts[0] ? (
      <button type="button" className="dp" onClick={() => onDept(p.depts[0]!)}>
        {nameOf(m, 'dept', p.depts[0])}
      </button>
    ) : (
      <Faint>None</Faint>
    );
  if (p.hidden && NUMBERS.has(c.of)) return <Edge m={m} c={c}>{null}</Edge>;
  if (c.of === 'used') return <Faint on={p.last === null}>{lastSaid(p)}</Faint>;
  if (c.of === 'spent') return <Edge m={m} c={c}><Spent v={used(p)} /></Edge>;
  if (c.of === 'lost') return <Edge m={m} c={c}><Lost v={untold(p)} /></Edge>;
  if (c.of === 'failed') return <Edge m={m} c={c}><Faint on={!fails(p)}>{fails(p).toLocaleString('en-US')}</Faint></Edge>;
  if (c.of === 'day') return <Day rows={[p]} day={c.day} most={FULL.one} />;
  if (c.of === 'space') return p.spaces[c.ref] ? <span className={`rl ${p.spaces[c.ref]}`}>{ROLE[p.spaces[c.ref]!]}</span> : null;
  return <Hold is={markOf(p, c.ref)} {...(p.hold[c.ref] ? { h: p.hold[c.ref]! } : {})} failed={failSaid(p, c.ref)} />;
}

/** What a cell says when it is pointed at. */
export function cellSays(m: PaneModel, p: PanePerson, c: Col): string | undefined {
  if (c.of === 'name') return p.name;
  if (c.of === 'dept') return deptPath(m, p) || undefined;
  if (p.hidden && NUMBERS.has(c.of)) return `${p.name}: their own numbers are not yours to see`;
  if (c.of === 'day') return `${p.name}, ${c.name}: ${money(p.spend[c.day] ?? 0)}`;
  if (c.of === 'space') return `${p.name}, ${c.name}: ${p.spaces[c.ref] ? ROLE[p.spaces[c.ref]!] : 'no access'}`;
  return c.of === 'tool' ? `${p.name}, ${c.name}: ${markSays(markOf(p, c.ref), m)}` : undefined;
}

/** Money no person stands for. It has no department, so that column, where it shows, says what it is. */
export function AppCell({ m, a, c, note }: { readonly m: PaneModel; readonly a: Apart; readonly c: Col; readonly note: boolean }): ReactNode {
  if (c.of === 'name') return <><span className="who">{a.name}</span>{note && !a.people ? <span className="tag q">App</span> : null}</>;
  if (c.of === 'dept') return <Faint>{a.people ? pl(a.people, 'person', 'people') : 'App, not a person'}</Faint>;
  if (c.of === 'spent') return <Spent v={used(a)} />;
  if (c.of === 'lost') return <Edge m={m} c={c}><Lost v={untold(a)} /></Edge>;
  if (c.of === 'day') return <Day rows={[a]} day={c.day} most={FULL.one} />;
  return c.of === 'failed' ? <Edge m={m} c={c}>{null}</Edge> : null;
}

/** How many of these people hold a tool or open a space, over a bar of what they do with it. */
function Share({ people, c }: { readonly people: readonly PanePerson[]; readonly c: Col }) {
  const n = { good: 0, bad: 0, rest: 0 };
  for (const p of people) {
    if (c.of === 'space') {
      const r = p.spaces[c.ref];
      if (r) n[r === 'read' ? 'rest' : 'good'] += 1;
      continue;
    }
    const k = markOf(p, c.ref);
    if (k !== 'none' && k !== 'gap') n[k === 'use' ? 'good' : k === 'fail' ? 'bad' : 'rest'] += 1;
  }
  const has = n.good + n.bad + n.rest;
  if (!has) return null;
  return (
    <>
      {has.toLocaleString('en-US')}
      <span className="sh" aria-hidden>
        {(['good', 'bad', 'rest'] as const).map((k) => (n[k] ? <i key={k} className={k} style={{ flexGrow: n[k] }} /> : null))}
        {people.length > has ? <i style={{ flexGrow: people.length - has }} /> : null}
      </span>
    </>
  );
}

/** What a heading, or the foot, says of everybody under it. */
export function ManyCell({ m, people, apart = [], c, onTool }: { readonly m: PaneModel; readonly people: readonly PanePerson[]; readonly apart?: readonly Apart[]; readonly c: Col; readonly onTool?: () => void }): ReactNode {
  const all = [...people, ...apart];
  // A total some of them are left out of is not said as if it were everyone's.
  if ((c.of === 'spent' || c.of === 'lost' || c.of === 'day') && leftOut({ people, apart })) return <Edge m={m} c={c}>{null}</Edge>;
  if (c.of === 'failed' && people.some((p) => p.hidden)) return <Edge m={m} c={c}>{null}</Edge>;
  if (c.of === 'dept') return <span className="q">{pl(new Set(people.flatMap((p) => p.depts[0] ?? [])).size, 'department')}</span>;
  // Of the few whose use shows, a count would read as everyone's.
  if (c.of === 'used') return !people.length || people.some((p) => p.hidden) ? null : <span title="Used AI in the last 30 days">{people.filter(usedLately).length} <span className="q">of {people.length}</span></span>;
  if (c.of === 'spent') return money(sum(all.map(used)));
  if (c.of === 'lost') return <Edge m={m} c={c}><Lost v={sum(all.map(untold))} /></Edge>;
  if (c.of === 'failed') return <Edge m={m} c={c}><Faint on={!people.some(fails)}>{sum(people.map(fails)).toLocaleString('en-US')}</Faint></Edge>;
  if (c.of === 'day') return <Day rows={all} day={c.day} most={FULL.many} />;
  if (c.of !== 'tool' && c.of !== 'space') return null;
  const share = <Share people={people} c={c} />;
  return onTool ? (
    <button type="button" className="t" title={c.of === 'tool' ? `Show who holds ${c.name}` : `Show who can open ${c.name}`} onClick={onTool}>
      {share}
    </button>
  ) : (
    <span className="t">{share}</span>
  );
}

const Key = ({ mark, children }: { readonly mark: ReactNode; readonly children: ReactNode }) => <span>{mark}{children}</span>;

/** The colour key, under the grid. */
export function Legend({ x, across }: { readonly x: Shown; readonly across: Across }) {
  if (across === 'days')
    return (
      <div className="wg-key">
        <Key mark={<i className="dy" style={{ background: 'var(--accent)' }} />}>used and reported</Key>
        {x.m.computers ? <Key mark={<i className="dy" style={{ background: SEEN }} />}>only their computer reported it</Key> : null}
        <Key mark={<i className="dy" style={{ background: STRIPES }} />}>used, not reported</Key>
      </div>
    );
  if (across === 'spaces')
    return (
      <div className="wg-key">
        <Key mark={<span className="rl owner">Owns</span>}>theirs to keep</Key>
        <Key mark={<span className="rl">Edit</span>}>may change it</Key>
        <Key mark={<span className="rl read">Read</span>}>may read it</Key>
        <span>blank: cannot open it</span>
      </div>
    );
  const holds = x.people.flatMap((p) => Object.values(p.hold));
  const [counts, blind] = [holds.some(([n]) => n !== null), holds.some(([n]) => n === null)];
  return (
    <div className="wg-key">
      {counts ? <Key mark={<Hold is="use" h={[836, 0]} />}>used, times in 30 days</Key> : null}
      {counts ? <Key mark={<Hold is="idle" h={[0, 0]} />}>holds it, not used</Key> : null}
      {blind ? <Key mark={<Hold is="held" />}>holds it, use not counted</Key> : null}
      {counts ? <Key mark={<Hold is="fail" failed="5/5" />}>fails for them now, of its calls in two weeks</Key> : null}
      <Key mark={<Hold is="gap" />}>their {kin(x.m)} has it, they do not</Key>
      <span>blank: does not hold it</span>
    </div>
  );
}
