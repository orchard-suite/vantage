/**
 * Two pages every signed-in person reads (VAN-3093), as the app draws
 * them: the standards library at /standards, every scope with the lines
 * that bind it, and one scope's lines with why each binds there and every
 * scope it reaches; and a department's front page at /scopes/<scope>: its
 * domain lines, its people, its programs, and the names of its workspaces.
 */
import type { FrontPage } from '../scopes/homes.ts';
import type { LibraryPage, LibraryScope } from '../standards/library.ts';
import { WITHHELD } from '../standards/access.ts';
import { domainText } from '../standards/text.ts';
import { plural } from './library.ts';
import type { AreaView, Link, LineView } from './standard-page.ts';

const libHref = (key: string): string => `/standards/${encodeURIComponent(key)}`;
const WHY: Readonly<Record<LibraryPage['lines'][number]['why'], string>> = { own: 'Its own', inherited: 'Inherited', domain: 'By domain' };

export interface LibraryView {
  readonly title: string;
  readonly sub: string;
  readonly withheld?: string;
  /** What the page says before a scope is picked. */
  readonly lead?: string;
  readonly areas: readonly AreaView[];
  /** What a picked scope says when no line the reader may read binds it. */
  readonly none?: string;
  readonly scopes: readonly { readonly name: string; readonly kind: string; readonly depth: number; readonly href: string; readonly current: boolean; readonly lines: string; readonly front?: string }[];
}

export interface FrontView {
  readonly title: string;
  /** The scope's kind: a department, a team. */
  readonly scopeKind: string;
  readonly steward?: string;
  readonly library: string;
  readonly home?: Link;
  readonly areas: readonly AreaView[];
  readonly none?: string;
  readonly people: readonly string[];
  readonly programs: readonly string[];
  readonly workspaces: readonly string[];
}

function areasOf(page: LibraryPage): AreaView[] {
  const row = (l: LibraryPage['lines'][number]): LineView => ({
    binding: l.binding,
    line: l.line,
    marks: [{ text: l.ref, strong: true }, { text: l.title }, { pill: WHY[l.why], tone: l.why === 'domain' ? 'info' : '' }, { text: l.how }, ...(l.exceptions ? [{ pill: plural(l.exceptions, 'exception'), tone: 'warn' as const }] : [])],
    reach: `Reaches ${l.reaches.join(', ') || 'only here'}.`,
  });
  const domains = page.domains.flatMap((d): AreaView[] => {
    const list = page.lines.filter((l) => l.topic === d.topic);
    return list.length ? [{ title: `Domain: ${d.topic}`, note: domainText(d), lines: list.map(row) }] : [];
  });
  const house = page.lines.filter((l) => l.topic === undefined);
  return [...domains, ...(house.length ? [{ title: 'House lines', lines: house.map(row) }] : [])];
}

export function libraryView(index: readonly LibraryScope[], page?: LibraryPage): LibraryView {
  const scopes = index.map((s) => ({ name: s.name, kind: s.kind, depth: s.depth, href: libHref(s.key), current: s.key === page?.scope.key, lines: `${plural(s.lines, 'line')}${s.withheld ? ', and house lines for its members' : ''}`, ...(s.home ? { front: `/scopes/${encodeURIComponent(s.key)}` } : {}) }));
  if (!page) return { title: 'Standards library', sub: 'Every scope and the lines that bind it.', lead: 'Pick a scope to read each line that binds it, why, and every scope it reaches.', areas: [], scopes };
  return {
    title: `Standards: ${page.scope.name}`,
    sub: `${page.scope.kind}${page.edition ? `, edition ${page.edition}` : ', no edition yet'}`,
    ...(page.withheld ? { withheld: WITHHELD } : {}),
    areas: areasOf(page),
    ...(page.lines.length ? {} : { none: `No line you may read binds ${page.scope.name}.` }),
    scopes,
  };
}

export function frontView(f: FrontPage): FrontView {
  return {
    title: f.scope.name,
    scopeKind: f.scope.kind,
    ...(f.scope.steward ? { steward: f.scope.steward } : {}),
    library: libHref(f.scope.id),
    ...(f.home.opens ? { home: { label: `Open ${f.home.name}`, href: `/w/${encodeURIComponent(f.home.slug)}` } } : {}),
    areas: f.domains.map((d) => ({ title: `Domain: ${d.pin.topic}`, note: domainText(d.pin), none: 'No line yet.', lines: d.lines.map((l): LineView => ({ binding: l.binding, line: l.line, marks: [{ text: l.ref, strong: true }, { text: l.title }] })) })),
    ...(f.domains.length ? {} : { none: `${f.scope.name} holds no domain yet.` }),
    people: f.people,
    programs: f.programs,
    workspaces: f.workspaces,
  };
}
