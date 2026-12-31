/**
 * What the Control room counts of everybody's instructions, from the one
 * model the hub sends (VAN-5048): what is wrong for each person, the worst
 * first, how full their instructions are, and which layers fill them.
 * Plain functions, so the page, a person's own page, and the text agree.
 */
import { markOf, pl } from './facts.ts';
import type { PaneReads, PaneSource, PersonReads, SourceKind } from './reads-shape.ts';
import type { PaneModel, PanePerson } from './shape.ts';

/** From here up, a person's instructions are near what a stack may hold. */
const FULL = 0.9;

export interface Wrong {
  readonly is: 'fails' | 'taken' | 'misses' | 'full' | 'old' | 'none';
  readonly tone: 'bad' | 'warn';
  /** As a row says it: Mail fails. */
  readonly says: string;
}

export const readsOf = (m: PaneModel, p: Pick<PanePerson, 'id'>): PersonReads | undefined => m.reads?.people[p.id];
export const isFull = (reads: Pick<PaneReads, 'budget'>, r: Pick<PersonReads, 'total'>): boolean => r.total >= reads.budget * FULL;
/** The sources that should reach them, as most of their department has them, and do not. */
export const missedBy = (m: PaneModel, p: Pick<PanePerson, 'id'>): readonly PaneSource[] => (m.reads?.sources ?? []).filter((s) => s.miss.includes(p.id));

/** What is wrong for one person's agent, the worst first. */
export function wrongOf(m: PaneModel, p: PanePerson): readonly Wrong[] {
  const r = readsOf(m, p);
  if (!m.reads || !r) return [];
  const failing = m.tools.filter((t) => markOf(p, t.id) === 'fail');
  const missed = missedBy(m, p);
  return [
    ...(failing.length ? [{ is: 'fails' as const, tone: 'bad' as const, says: failing.length > 1 ? `${failing.length} tools fail` : `${failing[0]!.name} fails` }] : []),
    ...(isFull(m.reads, r) ? [{ is: 'full' as const, tone: 'warn' as const, says: 'Near the limit' }] : []),
    ...(missed.length ? [{ is: 'misses' as const, tone: 'warn' as const, says: `Misses ${missed.length > 1 ? `${missed.length} sources` : missed[0]!.name}` }] : []),
    ...(r.taken.length ? [{ is: 'taken' as const, tone: 'warn' as const, says: `${pl(r.taken.length, 'tool')} taken` }] : []),
    ...(r.old.length ? [{ is: 'old' as const, tone: 'warn' as const, says: 'Reads an old copy' }] : []),
    ...(m.departments.length && !p.depts.length ? [{ is: 'none' as const, tone: 'warn' as const, says: 'No department' }] : []),
  ];
}
const RANK: readonly Wrong['is'][] = ['none', 'old', 'taken', 'misses', 'full', 'fails'];
/** How bad it is for one person: the worst thing first, then how many there are. */
export const wrongness = (m: PaneModel, p: PanePerson): number => {
  const all = wrongOf(m, p);
  return all[0] ? (RANK.indexOf(all[0].is) + 1) * 10 + Math.min(9, all.length) : 0;
};

/** The colour a source's part of the bar takes: the organization, the persona, a broad layer, a narrower one, a space, or their own. */
export type Hue = 'org' | 'sty' | 'dom' | 'dom2' | 'spc' | 'you' | 'none';
const HUES: Readonly<Record<Exclude<SourceKind, 'domain'>, Hue>> = { org: 'org', personas: 'sty', spaces: 'spc', hand: 'none', own: 'you' };
export const hueOf = (s: Pick<PaneSource, 'kind' | 'depth'>): Hue => (s.kind === 'domain' ? (s.depth > 1 ? 'dom2' : 'dom') : HUES[s.kind]);

export interface Piece {
  readonly hue: Hue;
  readonly name: string;
  readonly chars: number;
}
/** What fills one person's bar, in the order an agent reads it. */
export function piecesOf(reads: PaneReads, r: PersonReads): readonly Piece[] {
  const from = new Set(r.from);
  return reads.sources.flatMap((s): Piece[] => {
    if (s.kind === 'personas') return [{ hue: 'sty', name: 'Persona', chars: r.style }];
    if (s.kind === 'own') return r.own === null ? [] : [{ hue: 'you', name: s.name, chars: r.own }];
    return (s.kind === 'org' || s.kind === 'domain') && from.has(s.id) ? [{ hue: hueOf(s), name: s.name, chars: s.chars }] : [];
  });
}
export const piecesSay = (all: readonly Piece[]): string => all.map((x) => `${x.name}: ${x.chars.toLocaleString('en-US')} characters`).join('. ');

/** The layers a grid gives a column each: what everybody or a department reads. */
export const columnSources = (reads: PaneReads): readonly PaneSource[] => reads.sources.filter((s) => s.kind === 'org' || (s.kind === 'domain' && !s.bare));

/** What a source is to one person: read, held on a computer as an old version, missed, or not for them. */
export function readMark(r: PersonReads, s: PaneSource, id: string): 'reads' | 'misses' | { readonly old: number } | undefined {
  const old = r.old.find((o) => o.source === s.id);
  if (old) return { old: old.version };
  return r.from.includes(s.id) ? 'reads' : s.miss.includes(id) ? 'misses' : undefined;
}

/** The middle of some numbers. */
export function middle(all: readonly number[]): number {
  const v = [...all].sort((a, b) => a - b);
  const at = Math.floor(v.length / 2);
  return v.length % 2 ? v[at]! : Math.round(((v[at - 1] ?? 0) + (v[at] ?? 0)) / 2);
}

/** The page's first sentence, over the Instructions columns. */
export function readsSentence(m: PaneModel, people: readonly PanePerson[], name: string): string {
  const reads = m.reads!;
  const here = people.filter((p) => reads.people[p.id]);
  const sets = columnSources(reads).filter((s) => s.kind === 'org' || here.some((p) => reads.people[p.id]!.from.includes(s.id))).length;
  const miss = here.filter((p) => missedBy(m, p).length).length;
  const near = here.filter((p) => isFull(reads, reads.people[p.id]!)).length;
  // A count stays on the line of what it counts.
  const tail = [miss ? `${pl(miss, 'person', 'people').replace(' ', '\u00a0')} ${miss === 1 ? 'misses' : 'miss'} one` : '', near ? `${miss ? near.toLocaleString('en-US') : pl(near, 'person', 'people')} ${near === 1 ? 'is' : 'are'} near the limit` : ''].filter(Boolean).join(', and ');
  return `${name ? `${name}: ` : ''}${pl(here.length, 'person', 'people')} ${here.length === 1 ? 'reads' : 'share'} ${pl(sets, 'set')} of instructions. ${tail ? `${tail}.` : 'Nobody misses one, and nobody is near the limit.'}`;
}
