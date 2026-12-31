/** The Instructions columns of the Control room's grid (VAN-5048): what is wrong for each person, how full their instructions are, and which sources they read. */
import type { ReactNode } from 'react';
import { deptPath, nameOf, pl, type Shown } from '../../../../hub/src/web/admin-pane/facts.ts';
import { SOURCE } from '../../../../hub/src/web/admin-pane/rows.ts';
import { columnSources, isFull, middle, piecesOf, piecesSay, readMark, readsOf, wrongOf } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import type { PaneReads } from '../../../../hub/src/web/admin-pane/reads-shape.ts';
import type { PaneModel, PanePerson } from '../../../../hub/src/web/admin-pane/shape.ts';
import { YES, type Col } from './cells.tsx';
import { Meter, n } from './meter.tsx';

const LETTER = 6.4;
/** The same, for a source's name in the head: a name of more than one word stays on its line. */
const headed = (name: string): number => Math.round(name.length * (name.includes(' ') ? 7 : 6.2)) + 14;
/** The room a name and a department take: enough for the longest one here, within these. */
const NAME = [134, 214] as const;
const DEPT = [98, 176] as const;
const LEAST = 48;
/** Room for the words under the name of a source that says nothing yet. */
const QUIET = 62;
const wide = (names: readonly string[], [least, most]: readonly [number, number], pad: number): number => Math.round(Math.min(most, Math.max(least, ...names.map((x) => x.length * LETTER + pad))));

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The sources, their own words, and the persona: the columns a person may hide. */
export const readsChoices = (reads: PaneReads): readonly { readonly id: string; readonly name: string }[] => [...columnSources(reads).map((s) => ({ id: `${SOURCE}${s.id}`, name: s.name })), { id: 'own', name: 'Own words' }, { id: 'persona', name: 'Persona' }];

export function readsColumns({ m, people }: Shown, reads: PaneReads, o: { readonly narrow: boolean; readonly hidden: ReadonlySet<string>; readonly grouped: boolean }): readonly Col[] {
  const col = (of: Col['of'], name: string, width: number, end = false, ref: string = of): Col => ({ id: of === 'source' ? `${SOURCE}${ref}` : of, of, name, width, end, ref, day: -1 });
  const all = [
    { ...col('name', 'Person', o.narrow ? 134 : wide(people.map((p) => p.name), NAME, 18) + (o.grouped ? 36 : 0)), pinned: true },
    ...(m.departments.length && !o.grouped ? [col('dept', 'Department', wide(people.map((p) => nameOf(m, 'dept', p.depts[0]) ?? ''), DEPT, 34))] : []),
    col('wrong', 'What is wrong', Math.max(142, ...people.map((p) => wrongOf(m, p)).map(([first, ...more]) => (first ? Math.round(first.says.length * LETTER) + (more.length ? 78 : 16) : 0)))),
    col('total', 'Reads in all', 101, true),
    ...columnSources(reads).map((s) => col('source', s.name, Math.max(s.silent ? QUIET : LEAST, headed(s.name)), true, s.id)),
    col('own', 'Own words', 58, true),
    col('persona', 'Persona', 86),
  ];
  return all.filter((c) => !o.hidden.has(c.id));
}

/** What the head of a source's column says under its name. */
export const sourceSize = (reads: PaneReads, id: string): string => {
  const s = reads.sources.find((x) => x.id === id);
  return !s?.chars ? 'none yet' : n(s.chars);
};

function Worst({ m, p }: { readonly m: PaneModel; readonly p: PanePerson }) {
  const all = wrongOf(m, p);
  const [first, ...more] = all;
  if (!first) return null;
  return (
    <span className="wr">
      <b className={first.tone === 'bad' ? 'b' : 'w'}>{first.says}</b>
      {more.length ? <small>and {more.length} more</small> : null}
    </span>
  );
}

const Edge = ({ children }: { readonly children: ReactNode }) => <span className="edge rd">{children}</span>;

export function ReadCell({ m, p, c }: { readonly m: PaneModel; readonly p: PanePerson; readonly c: Col }): ReactNode {
  const [reads, r] = [m.reads, readsOf(m, p)];
  if (!reads || !r) return null;
  if (c.of === 'wrong') return <Worst m={m} p={p} />;
  if (c.of === 'total')
    return (
      <span className={`edge rd${isFull(reads, r) ? ' near' : ''}`}>
        <Meter pieces={piecesOf(reads, r)} budget={reads.budget} />
        <span className="num">{n(r.total)}</span>
      </span>
    );
  if (c.of === 'own') return r.own === null ? <span className="q" title="Still being counted">…</span> : r.own ? <span className="num">{n(r.own)}</span> : <span className="q">0</span>;
  if (c.of === 'persona') return r.persona && r.persona !== 'default' ? capital(r.persona) : <span className="q">Default</span>;
  const s = reads.sources.find((x) => x.id === c.ref);
  const mark = s && readMark(r, s, p.id);
  if (!s || !mark) return null;
  if (mark === 'misses') return <span className="m g">+</span>;
  if (mark === 'reads') return <span className={s.silent ? 'm o' : 'm'}>{YES}</span>;
  return <span className="m old">v{mark.old}</span>;
}

/** What a cell says when it is pointed at. */
export function readSays(m: PaneModel, p: PanePerson, c: Col): string | undefined {
  const [reads, r] = [m.reads, readsOf(m, p)];
  if (!reads || !r) return undefined;
  if (c.of === 'wrong') return wrongOf(m, p).map((w) => w.says).join(', ') || 'Nothing is wrong';
  if (c.of === 'total') return piecesSay(piecesOf(reads, r).filter((x) => x.chars));
  if (c.of === 'dept') return deptPath(m, p) || undefined;
  if (c.of !== 'source') return undefined;
  const s = reads.sources.find((x) => x.id === c.ref);
  const mark = s && readMark(r, s, p.id);
  return s && `${p.name}, ${s.name}: ${mark === 'reads' ? (s.silent ? 'gets it, and it says nothing yet' : 'reads it') : mark === 'misses' ? 'should read it, does not' : mark ? `their computer still has version ${mark.old}` : 'not for them'}`;
}

/** What a heading, or the foot, says of everybody under it. */
export function ReadMany({ m, people, c }: { readonly m: PaneModel; readonly people: readonly PanePerson[]; readonly c: Col }): ReactNode {
  const all = people.flatMap((p) => readsOf(m, p) ?? []);
  if (c.of === 'dept') return <span className="q">{pl(new Set(people.flatMap((p) => p.depts[0] ?? [])).size, 'department')}</span>;
  if (c.of === 'wrong') return <span className="q">{pl(people.filter((p) => wrongOf(m, p).length).length, 'person', 'people')}</span>;
  if (c.of === 'total') return <Edge><span className="q">middle</span> {n(middle(all.map((r) => r.total)))}</Edge>;
  if (c.of === 'own') return n(all.filter((r) => r.own).length);
  if (c.of === 'persona') return <span className="q">{pl(new Set(all.map((r) => r.persona ?? 'default')).size, 'persona')}</span>;
  return c.of === 'source' ? n(all.filter((r) => r.from.includes(c.ref)).length) : null;
}

export function ReadLegend({ reads }: { readonly reads: PaneReads }) {
  return (
    <div className="wg-key">
      <span><span className="m">{YES}</span>reads it</span>
      <span><span className="m g">+</span>should read it, does not</span>
      <span><span className="m old">v6</span>their computer still has the old version</span>
      <span>blank: not for them</span>
      <span>The bar is full at {n(reads.budget)} characters, in no space</span>
    </div>
  );
}
