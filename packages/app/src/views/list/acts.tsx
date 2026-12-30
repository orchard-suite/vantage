/**
 * What a list does under a person's hand (VAN-5017): a row opens in the
 * peek; a box picks it for the acts on many; a row a person may order drags
 * to its place, and a drop on another group asks the hub for the change
 * that group stands for (a move, or a label), one call each through the
 * same verbs the API and the agents call; a cell's plus makes an item
 * there; a key on a focused row does the same without the peek. Every
 * view of the engine reads these from one context.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Display } from '../../../../hub/src/web/list/display.ts';
import type { Drop, Group, ListRow, ListSource } from '../../../../hub/src/web/list/model.ts';
import { send } from '../../lib/api.ts';
import { useActs } from '../../lib/acts.tsx';
import { useMoveForm } from '../../widgets/move-form.tsx';

const drops = (d: Group['drop']): readonly Drop[] => (d === undefined ? [] : 'move' in d || 'label' in d ? [d as Drop] : (d as readonly Drop[]));

/** The changes a group stands for on a row of this kind: a board that shows several kinds moves each to its own state. */
export const dropsFor = (d: Group['drop'], kind: string | undefined): readonly Drop[] => drops(d).filter((x) => !('move' in x) || x.kind === undefined || x.kind === kind);

/** Whether a group takes no row of this kind: it holds states, and none is the kind's. */
const refuses = (d: Group['drop'], kind: string | undefined): boolean => drops(d).some((x) => 'move' in x) && !dropsFor(d, kind).some((x) => 'move' in x);
const item = (key: string): string => `/api/v1/items/${encodeURIComponent(key)}`;

/** The calls a drop makes: each change the target stands for that the row's own group does not. A move whose kind asks for values opens its form, through `move`; it answers false when the person closes that form, and the rest is left. */
function changes(key: string, from: readonly Drop[], to: readonly Drop[], move: (key: string, to: string) => Promise<boolean>): (() => Promise<unknown>)[] {
  const had = new Set(from.map((d) => JSON.stringify(d)));
  return to
    .filter((d) => !had.has(JSON.stringify(d)))
    .map((d) => ('move' in d ? () => (d.asks ? move(key, d.move) : send('POST', `${item(key)}/move`, { to: d.move })) : () => send('PUT', '/api/v1/items', { item: key, labels: { [d.label]: d.value === '' ? null : d.value } })));
}

/** Where a dragged row would land: before or after a row, or on a group. */
type Over = { readonly row: string; readonly pos: 'before' | 'after' } | { readonly group: string } | null;

export interface ListActs {
  readonly src: ListSource;
  readonly d: Display;
  /** The page open in the peek. */
  readonly peek: string | undefined;
  readonly open: (href: string) => void;
  readonly picked: ReadonlySet<string>;
  readonly pick: (key: string, on: boolean) => void;
  readonly clear: () => void;
  /** Words for the person when a drop or an add did not land. */
  readonly say: (text: string) => void;
  /** What a row carries to drag and to take a drop. */
  readonly row: (r: ListRow, at?: Group) => RowDrag;
  /** What a group carries to take a drop; `id` tells apart the cells of a board in lanes. */
  readonly group: (id: string, drop: Group['drop']) => GroupDrop;
  /** Makes an item in a cell, with the cell's values. */
  readonly add: (drop: Group['drop']) => void;
  /** Asks the hub for each change a group stands for that the row's own group does not, as a drop does. */
  readonly change: (r: ListRow, from: Group['drop'], to: Group['drop']) => void;
}

/**
 * What a key does on a focused row or card, with no peek open (VAN-3060):
 * [ and ] send it to the group before or after it under the grouping
 * shown (a move, or a label), 1 to 5 set its priority and 0 clears it,
 * and c adds an item where it stands. Each is the change a drop or the
 * plus would ask for, through the same verbs.
 */
export function rowKeyAct(l: ListActs, r: ListRow, key: string): (() => void) | null {
  const shown = l.src.groupings.find((g) => g.id === l.d.group);
  const at = shown ? shown.groups.findIndex((g) => g.id === r.groups[shown.id]) : -1;
  const here = shown && at >= 0 ? shown.groups[at] : undefined;
  if (key === 'c') return l.src.add ? () => l.add(here?.drop) : null;
  if (!l.src.author) return null;
  if ((key === '[' || key === ']') && shown && here) {
    const to = shown.groups[at + (key === '[' ? -1 : 1)];
    return to?.drop ? () => l.change(r, here.drop, to.drop) : null;
  }
  const priority = l.src.groupings.find((g) => g.id === 'l-priority');
  if (priority && /^[0-5]$/.test(key)) {
    const to = key === '0' ? priority.groups.find((g) => g.id === '') : priority.groups[Number(key) - 1];
    return to?.drop && to.id !== r.groups[priority.id] ? () => l.change(r, undefined, to.drop) : null;
  }
  return null;
}

export interface RowDrag {
  readonly draggable?: true;
  readonly className: string;
  readonly onDragStart?: (e: DragEvent) => void;
  readonly onDragEnd?: () => void;
  readonly onDragOver: (e: DragEvent) => void;
  readonly onDrop: (e: DragEvent) => void;
}

export interface GroupDrop {
  readonly className: string;
  readonly onDragOver?: (e: DragEvent) => void;
  readonly onDrop?: (e: DragEvent) => void;
}

const Ctx = createContext<ListActs | null>(null);

export function useList(): ListActs {
  const c = useContext(Ctx);
  if (!c) throw new Error('A list view draws inside its list.');
  return c;
}

export function ListProvider({ src, d, peek, open, picked, pick, clear, say, children }: Pick<ListActs, 'src' | 'd' | 'peek' | 'open' | 'picked' | 'pick' | 'clear' | 'say'> & { readonly children: React.ReactNode }) {
  const { refresh, create } = useActs();
  const dragged = useRef<{ key: string; kind: string | undefined; from: readonly Drop[] } | null>(null);
  const [over, setOver] = useState<Over>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const { move, form } = useMoveForm();

  const land = useCallback(
    async (calls: (() => Promise<unknown>)[]): Promise<void> => {
      if (!calls.length) return;
      try {
        for (const [i, c] of calls.entries())
          if ((await c()) === false) {
            if (i) await refresh();
            return;
          }
        await refresh();
      } catch (e) {
        say(e instanceof Error ? e.message : 'That did not land.');
      }
    },
    [refresh, say],
  );

  /** The changes a row of this kind takes from a group, said when the group has no place for it. */
  const into = useCallback(
    (key: string, kind: string | undefined, from: readonly Drop[], to: Group['drop']): (() => Promise<unknown>)[] => {
      if (refuses(to, kind)) {
        say(`${key} stays where it is: that column holds no state of its type.`);
        return [];
      }
      return changes(key, from, dropsFor(to, kind), move);
    },
    [say, move],
  );

  const end = useCallback((): void => {
    dragged.current = null;
    setDragging(null);
    setOver(null);
  }, []);

  const row = useCallback(
    (r: ListRow, at?: Group): RowDrag => {
      const drag = src.author && src.ranked && r.movable === true;
      const mark = over && 'row' in over && over.row === r.key ? ` drop-${over.pos}` : '';
      const pos = (e: DragEvent): 'before' | 'after' => {
        const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
        return e.clientY < b.top + b.height / 2 ? 'before' : 'after';
      };
      return {
        ...(drag ? { draggable: true as const } : {}),
        className: `${dragging === r.key ? ' dragging' : ''}${mark}`,
        ...(drag
          ? {
              onDragStart: (e: DragEvent) => {
                dragged.current = { key: r.key, kind: r.groups['kind'], from: dropsFor(at?.drop, r.groups['kind']) };
                setDragging(r.key);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', r.key);
              },
              onDragEnd: end,
            }
          : {}),
        onDragOver: (e: DragEvent) => {
          const g = dragged.current;
          if (!g || g.key === r.key) return;
          e.preventDefault();
          e.stopPropagation();
          setOver({ row: r.key, pos: pos(e) });
        },
        onDrop: (e: DragEvent) => {
          const g = dragged.current;
          if (!g || g.key === r.key) return;
          e.preventDefault();
          e.stopPropagation();
          const place = pos(e) === 'before' ? { before: r.key } : { after: r.key };
          end();
          const moves = into(g.key, g.kind, g.from, at?.drop);
          // Two kinds share no order, so a card beside another kind's only moves.
          void land(refuses(at?.drop, g.kind) || g.kind !== r.groups['kind'] ? moves : [...moves, () => send('PUT', '/api/v1/items', { item: g.key, place })]);
        },
      };
    },
    [src.author, src.ranked, over, dragging, end, into, land],
  );

  const group = useCallback(
    (id: string, drop: Group['drop']): GroupDrop => {
      if (drop === undefined) return { className: '' };
      return {
        className: over && 'group' in over && over.group === id ? ' drop-on' : '',
        onDragOver: (e: DragEvent) => {
          if (!dragged.current) return;
          e.preventDefault();
          setOver({ group: id });
        },
        onDrop: (e: DragEvent) => {
          const g = dragged.current;
          if (!g) return;
          e.preventDefault();
          end();
          void land(into(g.key, g.kind, g.from, drop));
        },
      };
    },
    [over, end, into, land],
  );

  const add = useCallback(
    (drop: Group['drop']): void => {
      const a = src.add;
      if (!a) return;
      const labels: Record<string, string> = {};
      let to: Extract<Drop, { move: string }> | null = null;
      for (const x of dropsFor(drop, a.kind)) {
        if ('move' in x) to = x;
        else if (x.value !== '') labels[x.label] = x.value;
      }
      const made = async (key: string): Promise<void> => {
        if (to && to.move !== a.start) {
          const at = to.move;
          await (to.asks ? move(key, at) : send('POST', `${item(key)}/move`, { to: at })).catch((e: unknown) => say(`${key} was made in ${a.start}; it did not move to ${at}: ${e instanceof Error ? e.message : 'refused'}`));
        }
        await refresh();
      };
      create({ form: 'item', space: a.kind.slice(0, a.kind.indexOf('/')), kind: a.kind, labels, made });
    },
    [src.add, create, refresh, say, move],
  );

  const change = useCallback((r: ListRow, from: Group['drop'], to: Group['drop']): void => void land(into(r.key, r.groups['kind'], dropsFor(from, r.groups['kind']), to)), [into, land]);

  const value = useMemo<ListActs>(() => ({ src, d, peek, open, picked, pick, clear, say, row, group, add, change }), [src, d, peek, open, picked, pick, clear, say, row, group, add, change]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {form}
    </Ctx.Provider>
  );
}
