/**
 * The finished comments of the slide shown (VAN-5068): their numbers sit in
 * the bar under the slide, never on it, so nothing covers what they changed.
 * Pointing at one outlines its place on the slide, and pressing it opens the
 * comment.
 */
import { anchorLabel, RESULT_SAYS, slidePartName, type Result } from '../../hub/src/page-comments/contract.ts';
import type { CiteMark } from './cite.ts';
import { h } from './dom.ts';

/** Whether what a comment asked for is over: its mark has done its work on the slide. */
export const isOver = (r: Result | undefined): boolean => r === 'changed' || r === 'answered';

export interface PastHost {
  open(key: string, rect: DOMRect): void;
  /** The one pointed at, or none. */
  peek(key: string | undefined): void;
}

export class PastMarks {
  readonly el = h('div', 'v-cpast');
  private readonly row = h('div', 'v-cpast-row');
  private drawn = '';

  constructor(private readonly host: PastHost) {
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'Finished comments on this slide');
    this.el.append(h('span', 'v-cpast-h', 'Finished'), this.row);
    this.el.dataset['none'] = '';
  }

  /** Shows these marks. A button in place stays in place, so the pointer and the focus on it hold. */
  show(marks: readonly CiteMark[], lit: string | undefined): void {
    const now = JSON.stringify(marks.map((m) => [m.key, m.n, m.result]));
    if (now !== this.drawn) {
      this.drawn = now;
      this.host.peek(undefined);
      // It keeps its room when empty, so the arrows beside it hold still from slide to slide.
      this.el.toggleAttribute('data-none', !marks.length);
      this.row.replaceChildren(...marks.map((m) => this.button(m)));
    }
    for (const b of this.row.querySelectorAll<HTMLElement>('button')) b.setAttribute('aria-pressed', String(b.dataset['key'] === lit));
  }

  private button(m: CiteMark): HTMLButtonElement {
    const b = h('button', 'v-cpast-n', String(m.n));
    b.type = 'button';
    b.dataset['key'] = m.key;
    if (m.result) b.dataset['result'] = m.result;
    b.title = `${m.result ? `${RESULT_SAYS[m.result]}. ` : ''}${m.anchor.kind === 'slide' ? slidePartName(m.anchor) : anchorLabel(m.anchor)}`;
    b.setAttribute('aria-label', `Comment ${m.n}. ${b.title}`);
    for (const on of ['pointerenter', 'focus']) b.addEventListener(on, () => this.host.peek(m.key));
    for (const off of ['pointerleave', 'blur']) b.addEventListener(off, () => this.host.peek(undefined));
    b.addEventListener('click', () => this.host.open(m.key, b.getBoundingClientRect()));
    return b;
  }
}
