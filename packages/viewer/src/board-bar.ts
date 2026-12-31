/** The buttons of a whiteboard (VAN-3056): the tools at the stage's edge, and what may be done with what is chosen. */
import { BOARD_SHAPES, type BoardMark, type NamedArrow } from '@vantage/model/resolved';
import { h, iconButton } from './dom.ts';
import type { IconName } from './icons.ts';

export type Tool = 'pointer' | 'note' | 'shape' | 'text' | 'arrow';
export type Menu = 'color' | 'shape';

const COLORS = ['slate', 'blue', 'violet', 'emerald', 'amber', 'red', 'teal', 'pink'] as const;
const TOOLS: readonly { readonly tool: Tool; readonly icon: IconName; readonly title: string; readonly key: string }[] = [
  { tool: 'pointer', icon: 'pointer', title: 'Choose and move', key: 'Esc' },
  { tool: 'note', icon: 'sticky', title: 'Note', key: 'N' },
  { tool: 'shape', icon: 'shapes', title: 'Shape', key: 'S' },
  { tool: 'text', icon: 'words', title: 'Words', key: 'T' },
  { tool: 'arrow', icon: 'arrow', title: 'Arrow', key: 'A' },
];
const QUIET = 'v-btn v-quiet';
const SQUARE = 'v-btn v-icon-btn v-quiet';
const named = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

export interface ToolActs {
  readonly use: (tool: Tool) => void;
  readonly picture: () => void;
  readonly embed: () => void;
  readonly undo: () => void;
}

export function toolButtons(now: Tool, acts: ToolActs): HTMLElement[] {
  return [
    ...TOOLS.map((t) => {
      const b = iconButton(t.icon, `${t.title}  ${t.key}`, () => acts.use(t.tool === now ? 'pointer' : t.tool), SQUARE);
      b.setAttribute('aria-pressed', String(t.tool === now));
      return b;
    }),
    iconButton('picture', 'Picture', acts.picture, SQUARE),
    iconButton('embed', 'Live thing from the hub', acts.embed, SQUARE),
    h('span', 'v-sep'),
    iconButton('undo', 'Undo', acts.undo, SQUARE),
  ];
}

export interface Chosen {
  readonly marks: readonly BoardMark[];
  readonly arrow: NamedArrow | undefined;
  readonly menu: Menu | undefined;
  /** Where the live thing on the one mark chosen opens. */
  readonly href: string | undefined;
}

export interface ChosenActs {
  readonly open: (menu: Menu) => void;
  readonly set: (to: Readonly<Record<string, unknown>>) => void;
  readonly words: (arrow: string) => void;
  readonly edit: (mark: string) => void;
  readonly work: () => void;
  readonly diagram: () => void;
  readonly front: () => void;
  readonly drop: () => void;
}

function dotted(color: string, title: string, go: () => void): HTMLButtonElement {
  const b = iconButton('shapes', title, go, SQUARE);
  const dot = h('i', 'v-board-dot');
  dot.style.setProperty('--dot', `var(--path-${color})`);
  b.replaceChildren(dot);
  return b;
}

export function chosenButtons({ marks, arrow, menu, href }: Chosen, acts: ChosenActs): HTMLElement[] {
  const row = h('div', 'v-board-row');
  const one = marks.length === 1 ? marks[0] : undefined;
  const painted = marks.find((m) => m.picture === undefined && m.embed === undefined);
  if (arrow || painted) row.append(dotted((arrow ?? painted)?.color ?? (painted?.note !== undefined ? 'amber' : painted?.shape !== undefined ? 'blue' : 'slate'), 'Color', () => acts.open('color')));
  if (arrow) {
    row.append(iconButton('pen', 'Write on the arrow', () => acts.words(arrow.id), QUIET, 'Words'));
    const both = iconButton('connect', 'A head at each end', () => acts.set({ both: !arrow.both }), QUIET, 'Both ways');
    both.setAttribute('aria-pressed', String(!!arrow.both));
    row.append(both);
  } else {
    if (marks.every((m) => m.shape !== undefined)) row.append(iconButton('shapes', 'Outline', () => acts.open('shape'), SQUARE));
    if (one) row.append(iconButton('pen', one.embed ?? one.picture ? 'Name it on the board' : 'Write', () => acts.edit(one.id), SQUARE));
    const free = marks.filter((m) => m.note !== undefined && m.item === undefined).length;
    if (free) row.append(iconButton('check', 'File each note as an item, linked to it', acts.work, QUIET, free === 1 ? 'Make an item' : 'Make items'));
    if (marks.filter((m) => m.note !== undefined || m.shape !== undefined).length > 1) row.append(iconButton('flow', 'Lay these out as a diagram, linked from here', acts.diagram, QUIET, 'Make a diagram'));
    if (href) row.append(iconButton('open', 'Open it', () => open(href, '_blank', 'noopener'), SQUARE));
    row.append(iconButton('front', 'Bring to the front', acts.front, SQUARE));
  }
  row.append(iconButton('trash', 'Take off the board', acts.drop, SQUARE));
  return menu ? [row, picks(menu, marks[0]?.shape, acts)] : [row];
}

function picks(menu: Menu, shape: string | undefined, acts: ChosenActs): HTMLElement {
  const row = h('div', 'v-board-row');
  if (menu === 'color') {
    row.append(...COLORS.map((c) => dotted(c, named(c), () => acts.set({ color: c }))));
    return row;
  }
  const pick = h('select', 'v-input');
  pick.setAttribute('aria-label', 'Outline');
  for (const s of BOARD_SHAPES) {
    const o = h('option', undefined, named(s));
    o.value = s;
    pick.append(o);
  }
  pick.value = shape ?? 'rounded';
  pick.addEventListener('change', () => acts.set({ shape: pick.value }));
  row.append(pick);
  return row;
}
