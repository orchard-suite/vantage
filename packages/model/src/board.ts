/** What a whiteboard's marks and arrows are called and named by, for the engine and the browser alike (VAN-3056). */
import type { BoardArrow, BoardMark } from './schema-board.ts';

/** The outlines a shape on a board can have. */
export const BOARD_SHAPES = ['box', 'rounded', 'ellipse', 'diamond', 'pill', 'cylinder', 'cloud', 'hexagon', 'document'] as const;
export type BoardShape = (typeof BOARD_SHAPES)[number];

/** What a mark is: read from the field that says it. */
export const MARK_KINDS = ['note', 'shape', 'text', 'picture', 'embed'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

export function markKind(m: Pick<BoardMark, 'note' | 'shape' | 'picture' | 'embed'>): MarkKind {
  return m.note !== undefined ? 'note' : m.shape !== undefined ? 'shape' : m.picture !== undefined ? 'picture' : m.embed !== undefined ? 'embed' : 'text';
}

/** What a mark is called: its words on one line, its title, or what it draws. */
export function markName(m: BoardMark): string {
  const words = (m.note ?? m.text ?? m.title ?? m.embed ?? '').replace(/\s+/g, ' ').trim();
  return words || markKind(m);
}

export type NamedArrow = BoardArrow & { readonly id: string };

/** Every arrow with an id: its own, or one made from its ends, so an arrow written without one is still one thing to change. */
export function namedArrows(arrows: readonly BoardArrow[]): NamedArrow[] {
  const taken = new Set(arrows.flatMap((a) => (a.id === undefined ? [] : [a.id])));
  const end = (e: BoardArrow['from']): string => (typeof e === 'string' ? e : 'point');
  return arrows.map((a) => {
    if (a.id !== undefined) return { ...a, id: a.id };
    const base = `arrow-${end(a.from)}-${end(a.to)}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return { ...a, id };
  });
}

/** A whiteboard as a hand changes it: what lies on it, a later mark over an earlier one. */
export interface BoardState {
  readonly marks: readonly BoardMark[];
  readonly arrows: readonly NamedArrow[];
}

/**
 * One act on a board. Each names the marks it touches and nothing else, so
 * two people's acts on one board both stand, in whatever order they land.
 */
export type BoardOp =
  | { readonly op: 'add'; readonly mark: BoardMark }
  /** Changes the fields it names; null takes one off. A mark someone else took away stays away. */
  | { readonly op: 'set'; readonly id: string; readonly to: Readonly<Record<string, unknown>> }
  | { readonly op: 'arrow'; readonly arrow: NamedArrow }
  /** Takes marks and arrows away, and each arrow that named a mark that went. */
  | { readonly op: 'drop'; readonly ids: readonly string[] }
  | { readonly op: 'front'; readonly ids: readonly string[] };

export function applyBoard(board: BoardState, ops: readonly BoardOp[]): BoardState {
  let marks = [...board.marks], arrows = [...board.arrows];
  const put = <T extends { readonly id: string }>(list: T[], x: T): T[] => (list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : [...list, x]);
  for (const o of ops) {
    if (o.op === 'add') marks = put(marks, o.mark);
    else if (o.op === 'arrow') arrows = put(arrows, o.arrow);
    else if (o.op === 'set') marks = marks.map((m) => (m.id === o.id ? (Object.fromEntries(Object.entries({ ...m, ...o.to }).filter(([, v]) => v !== null && v !== undefined)) as unknown as BoardMark) : m));
    else if (o.op === 'drop') {
      marks = marks.filter((m) => !o.ids.includes(m.id));
      arrows = arrows.filter((a) => !o.ids.includes(a.id));
    } else marks = [...marks.filter((m) => !o.ids.includes(m.id)), ...marks.filter((m) => o.ids.includes(m.id))];
  }
  const there = new Set(marks.map((m) => m.id));
  return { marks, arrows: arrows.filter((a) => [a.from, a.to].every((e) => typeof e !== 'string' || there.has(e))) };
}
