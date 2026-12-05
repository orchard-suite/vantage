/**
 * The standard that binds a space (VAN-3018), as the app draws it: each
 * line one sentence with its binding word and the record that decided it,
 * under its area, with the scope it came from, the conflicts that hold it,
 * and the exceptions that bend it. Beside the lines: what it binds, its
 * open conflicts, the exceptions in force, and its editions. The line,
 * area, and band shapes here are the ones the exception, library, and
 * front pages draw too.
 */
import { recordUrl } from '../decisions/read.ts';
import { calendarDay, dayOf } from '../day.ts';
import { plural } from './library.ts';
import { BOTH, type StandardLine } from '../standards/model.ts';
import { WITHHELD } from '../standards/access.ts';
import { originOf, ownLine, type LineChange, type StandardModel } from './standard-data.ts';

export type Tone = '' | 'bad' | 'warn' | 'info';

/** One mark under a line: the record's key chip, words, or a pill that may link. */
export type LineMark =
  | { readonly key: string; readonly href?: string; readonly title?: string }
  | { readonly text: string; readonly strong?: true }
  | { readonly pill: string; readonly tone: Tone; readonly href?: string };

/** One line of a standard: its number when it has one, its binding word, its sentence, and the marks under it. */
export interface LineView {
  readonly id?: string;
  readonly n?: number;
  readonly binding: string;
  readonly line: string;
  readonly marks: readonly LineMark[];
  /** Every scope it reaches, in words. */
  readonly reach?: string;
}

/** One area of lines: folded open on a space's standard, a plain section in the library. */
export interface AreaView {
  readonly title: string;
  readonly count?: string;
  readonly fold?: true;
  readonly note?: string;
  readonly lines: readonly LineView[];
  /** What the area says when it holds no line. */
  readonly none?: string;
}

/** The lines another space set through a topic a scope handed it, apart from the house lines. */
export interface BandView {
  readonly title: string;
  readonly count: string;
  readonly note: string;
  readonly areas: readonly AreaView[];
}

export interface Link {
  readonly label: string;
  readonly href: string;
}

export interface KeyRef {
  readonly ref: string;
  readonly href?: string;
}

export interface CompareRow {
  readonly change: LineChange['change'];
  readonly word: string;
  readonly before?: { readonly binding: string; readonly line: string };
  readonly after?: { readonly binding: string; readonly line: string };
  readonly key: KeyRef;
}

export interface StandardView {
  readonly title: string;
  readonly sub: readonly string[];
  /** Its lead, who answers for it. */
  readonly steward?: string;
  /** The space a reader who writes here proposes a rule in. */
  readonly propose?: string;
  /** No edition binds the space yet. */
  readonly empty?: true;
  readonly compare: readonly (Link & { readonly checked?: boolean })[];
  /** The page shows an older edition: which, and where the newest is. */
  readonly old?: { readonly version: number; readonly newest: number; readonly href: string };
  readonly withheld?: string;
  readonly diff?: { readonly title: string; readonly said: string; readonly close: string; readonly rows: readonly CompareRow[] };
  readonly filters: readonly (Link & { readonly pressed: boolean })[];
  readonly bands: readonly BandView[];
  readonly areas: readonly AreaView[];
  readonly side: {
    readonly space: string;
    readonly conflicts: readonly { readonly text: string; readonly keys: readonly KeyRef[]; readonly link: Link }[];
    readonly exceptions: readonly (Link & { readonly note: string })[];
    readonly versions: readonly (Link & { readonly note: string; readonly current: boolean })[];
  };
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const base = (m: StandardModel): string => `/w/${encodeURIComponent(m.ws.slug)}/standard`;
const exceptionHref = (m: StandardModel, n: number): string => `${base(m)}/exceptions/${n}`;

const CHANGE_WORD: Record<LineChange['change'], string> = { added: 'Added', removed: 'Removed', changed: 'Changed' };

/** What changed between the shown edition and the one picked: each line added, removed, or changed, the old words struck through. */
function compareOf(m: StandardModel, shown: number, c: NonNullable<StandardModel['compare']>): NonNullable<StandardView['diff']> {
  const [from, to] = c.version < shown ? [c.version, shown] : [shown, c.version];
  const count = (k: LineChange['change']): number => c.changes.filter((x) => x.change === k).length;
  const said = c.changes.length ? (['added', 'changed', 'removed'] as const).filter((k) => count(k)).map((k) => `${count(k)} ${k}`).join(', ') : 'no rule changed';
  const rows = c.changes.map((x): CompareRow => ({ change: x.change, word: CHANGE_WORD[x.change], ...(x.before && x.change !== 'added' ? { before: x.before } : {}), ...(x.after ? { after: x.after } : {}), key: { ref: x.ref, href: recordUrl(x.workspace, x.ref) } }));
  return { title: `Version ${to} against version ${from}`, said, close: m.newest !== undefined ? `${base(m)}?edition=${shown}` : base(m), rows };
}

const NO_SIDE = (space: string): StandardView['side'] => ({ space, conflicts: [], exceptions: [], versions: [] });

export function standardView(m: StandardModel, spaceName: string): StandardView {
  const e = m.edition;
  const propose = m.ws.role === 'author' ? { propose: m.ws.slug } : {};
  const title = `The standard for ${spaceName}`;
  if (!e) return { title, sub: [m.title], ...propose, empty: true, compare: [], filters: [], bands: [], areas: [], side: NO_SIDE(spaceName) };
  const lines = e.body.lines;
  const number = new Map(lines.map((l, i) => [l.ref, i + 1]));
  const origin = (l: StandardLine): string => originOf(l, m.ws.slug);
  const origins = [...new Set(lines.map(origin).filter((o) => o !== 'own'))];
  const own = lines.filter((l) => origin(l) === 'own').length;
  const count = (o: string): number => lines.filter((l) => origin(l) === o).length;
  const setter = (l: StandardLine): string => m.spaces.get(l.workspace) ?? l.workspace;
  const scope = (key: string): string => m.scopes.get(key) ?? key;
  const originName = (o: string): string => (o.startsWith('set:') ? `Set by ${m.spaces.get(o.slice(4)) ?? o.slice(4)}` : `From ${scope(o)}`);
  const shown = m.from !== undefined ? lines.filter((l) => origin(l) === m.from) : lines;
  const at = (q: string | undefined): string => `${base(m)}${q !== undefined || m.newest !== undefined ? `?${new URLSearchParams({ ...(q !== undefined ? { from: q } : {}), ...(m.newest !== undefined ? { edition: String(e.version) } : {}) }).toString()}` : ''}`;
  const filters = origins.length ? [{ label: `All ${lines.length}`, href: at(undefined), pressed: m.from === undefined }, ...(own ? [{ label: `Its own ${own}`, href: at('own'), pressed: m.from === 'own' }] : []), ...origins.map((o) => ({ label: `${originName(o)} ${count(o)}`, href: at(o), pressed: m.from === o }))] : [];
  const conflicts = e.body.conflicts ?? [];
  const lineOf = (l: StandardLine): LineView => {
    const n = number.get(l.ref)!;
    const against = conflicts
      .filter((c) => c.lines.includes(l.ref))
      .map((c): LineMark => {
        const other = c.lines.find((x) => x !== l.ref) ?? '';
        return { pill: `Conflicts with rule ${number.get(other) ?? other}${c.holds !== BOTH && c.holds !== l.ref ? ', paused' : ''}`, tone: 'bad', href: `/conflicts/${c.conflict}` };
      });
    const bent = e.body.exceptions.filter((x) => x.line_record === l.record).map((x): LineMark => ({ pill: `Exception ${x.exception} until ${calendarDay(x.ends)}`, tone: 'warn', href: exceptionHref(m, x.exception) }));
    // A line set through a handed topic names the space that set it; on that space's own page, how far it reaches.
    const where: LineMark = ownLine(l, m.ws.slug) ? { text: spaceName } : l.topic !== undefined ? { text: `Set by ${setter(l)}`, strong: true } : { text: `From ${scope(l.from)}` };
    const reach: LineMark[] = l.topic !== undefined && ownLine(l, m.ws.slug) ? [{ pill: `Applies to everyone in ${scope(l.from)}`, tone: '' }] : [];
    const held: LineMark[] = l.held !== undefined ? [{ pill: `Paused until conflict ${l.held} is settled`, tone: '' }] : [];
    return { id: `line-${n}`, n, binding: l.position.binding, line: l.position.line, marks: [{ key: l.ref, href: recordUrl(l.workspace, l.ref), title: l.title }, where, ...reach, { text: `Applies to ${l.position.binds.join(', ')}` }, ...against, ...bent, ...held] };
  };
  const byArea = (list: readonly StandardLine[]): AreaView[] =>
    [...new Set(list.map((l) => l.area))].map((a) => {
      const these = list.filter((l) => l.area === a);
      return { title: a, count: plural(these.length, 'rule'), fold: true, lines: these.map(lineOf) };
    });
  // Lines another space set through a handed topic stand apart from the scope's own and inherited lines: they are that space's, binding here by the topic.
  const handed = (l: StandardLine): boolean => l.topic !== undefined && !ownLine(l, m.ws.slug);
  // One band per domain: the space that set its lines and the topic they reach by.
  const domain = (l: StandardLine): string => `${origin(l)} ${l.from} ${l.topic}`;
  const bands = [...new Set(shown.filter(handed).map(domain))].map((d): BandView => {
    const list = shown.filter((l) => handed(l) && domain(l) === d);
    const l0 = list[0]!;
    const by = setter(l0);
    const pin = e.body.domains?.find((x) => x.topic === l0.topic && x.scope === l0.from);
    return { title: `${pin?.name ?? cap(l0.topic!)} rules, set by ${by}`, count: plural(list.length, 'rule'), note: `${by} sets the ${pin?.name ?? l0.topic} rules. They apply ${pin?.applies ? pin.applies.replace(/[.\s]+$/, '') : 'to everyone'}.`, areas: byArea(list) };
  });
  const from = origins.filter((o) => !o.startsWith('set:'));
  const tally = [`${plural(own, 'rule')} of its own`, ...(from.length ? [`${from.reduce((n, o) => n + count(o), 0)} from ${plural(from.length, 'area')} above`] : []), ...origins.filter((o) => o.startsWith('set:')).map((o) => `${count(o)} ${originName(o).replace(/^Set/, 'set')}`)];
  const others = m.editions.filter((x) => x.state === 'published' && x.version !== e.version);
  const compareHref = (v: number): string => `${base(m)}?${new URLSearchParams({ ...(m.newest !== undefined ? { edition: String(e.version) } : {}), compare: String(v) }).toString()}`;
  const ruleN = (ref: string): string => String(number.get(ref) ?? ref);
  return {
    title,
    sub: [m.title, `Version ${e.version}${e.publishedAt ? `, published ${calendarDay(dayOf(e.publishedAt))}` : ''}`, tally.join(', ')],
    ...(e.manifest.steward ? { steward: e.manifest.steward } : {}),
    ...propose,
    compare: others.map((x) => ({ label: `With version ${x.version}`, href: compareHref(x.version), ...(m.compare ? { checked: m.compare.version === x.version } : {}) })),
    ...(m.newest !== undefined ? { old: { version: e.version, newest: m.newest, href: base(m) } } : {}),
    ...(m.withheld ? { withheld: `${WITHHELD} You can see its topic rules.` } : {}),
    ...(m.compare ? { diff: compareOf(m, e.version, m.compare) } : {}),
    filters,
    // Domain lines first, by domain, with when each applies; then the house lines by area (VAN-3092).
    bands,
    areas: byArea(shown.filter((l) => !handed(l))),
    side: {
      space: spaceName,
      conflicts: conflicts.map((c) => ({ text: `Rule ${ruleN(c.lines[0])} and rule ${ruleN(c.lines[1])} clash. ${c.holds === BOTH ? 'Both apply until it is settled.' : `${c.holds} applies until it is settled.`} Decided by`, keys: c.lines.map((r) => ({ ref: r, href: recordUrl(m.ws.slug, r) })), link: { label: `Open conflict ${c.conflict}`, href: `/conflicts/${c.conflict}` } })),
      exceptions: e.body.exceptions.map((x) => ({ label: `Exception ${x.exception} to ${x.line}`, href: exceptionHref(m, x.exception), note: `Rule ${ruleN(x.line)}, ends ${calendarDay(x.ends)}` })),
      versions: m.editions
        .filter((x) => x.state === 'published')
        .slice(0, 6)
        .map((x) => ({ label: `Version ${x.version}`, href: `${base(m)}?edition=${x.version}`, current: x.version === e.version, note: `${x.published_at ? `${calendarDay(dayOf(x.published_at))}, ` : ''}${plural(x.lines, 'rule')}, ${plural(x.changes, 'change')}` })),
    },
  };
}
