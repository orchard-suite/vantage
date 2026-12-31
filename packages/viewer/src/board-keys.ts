/** The keys and the clipboard of a whiteboard, while one is on the stage for someone who may change it. */
import type { BoardHands } from './board-hands.ts';

const STEP = 4;
const BIG_STEP = 16;
const NUDGE: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const TOOL = { n: 'note', s: 'shape', t: 'text', a: 'arrow' } as const;

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function wireBoardKeys(hands: BoardHands, signal: AbortSignal): void {
  let taken: BoardHands['taken'] | undefined;
  /** A key counts here when nothing else on the page holds it: a field, a dialog, a menu. */
  const mine = (e: Event): boolean => !!hands.view && !typing(e.target) && ![...document.querySelectorAll('dialog[open],[role=menu],[role=dialog]')].some((el) => el.checkVisibility({ visibilityProperty: true }));

  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !mine(e)) return;
    const act = keyOf(e, hands);
    if (!act) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    act();
  }, { capture: true, signal });

  document.addEventListener('copy', (e) => {
    if (!mine(e) || !hands.taken.marks.length || !getSelection()?.isCollapsed) return;
    taken = hands.taken;
    e.clipboardData?.setData('text/plain', taken.words);
    e.preventDefault();
  }, { signal });

  document.addEventListener('paste', (e) => {
    if (!mine(e)) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    const words = e.clipboardData?.getData('text/plain') ?? '';
    if (!files.length && !words.trim() && !taken) return;
    e.preventDefault();
    if (files.length) for (const f of files) void hands.picture(f);
    // What was copied from this board comes back as the marks it was.
    else if (taken && words === taken.words) hands.copy(taken.marks, taken.arrows);
    else if (words.trim()) hands.paste(words.trim());
  }, { signal });
}

function keyOf(e: KeyboardEvent, hands: BoardHands): (() => void) | undefined {
  const cmd = e.metaKey || e.ctrlKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.altKey) return undefined;
  if (cmd) {
    if (e.shiftKey) return undefined;
    if (key === 'z') return () => hands.undo();
    if (key === 'a') return () => hands.all();
    if (key === 'd' && hands.taken.marks.length) return () => hands.copy();
    return undefined;
  }
  if (key in TOOL && !e.shiftKey) return () => hands.use(TOOL[key as keyof typeof TOOL]);
  if (!hands.choosing) return undefined;
  if (key === 'Delete' || key === 'Backspace') return () => hands.drop();
  const [mark, ...more] = hands.taken.marks;
  if (key === 'Enter' && mark && !more.length) return () => hands.edit(mark.id);
  const to = NUDGE[key];
  const by = e.shiftKey ? BIG_STEP : STEP;
  return to && mark ? () => hands.nudge(to[0] * by, to[1] * by) : undefined;
}
