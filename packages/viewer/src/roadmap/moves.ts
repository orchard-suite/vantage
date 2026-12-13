/**
 * What waits on the reader (VAN-3166 point 6), as two small status dots in
 * the bar: the gates that wait on the reader, and the builders that look
 * stuck. A quiet dot says all is well; a count opens its list, each with
 * its act. A gate's act opens where it is answered, reviewed, approved,
 * ruled, or applied; a nudge tells the stuck builder to say where it
 * stands, as its person would.
 */
import type { ScheduleAct, ScheduleMove } from '@vantage/layout/core';
import { h } from '../dom.ts';

const ACT: Readonly<Record<ScheduleAct, string>> = { answer: 'Answer', review: 'Review', approve: 'Approve', rule: 'Rule', apply: 'Apply', start: 'Start', nudge: 'Nudge it' };

/** The words a nudge sends a builder. */
export const nudgeText = (key: string): string => `You have been quiet a while on ${key}. Say where it stands: what you are waiting on, or what you do next.`;

export interface MovesHost {
  nudge(run: string, key: string): Promise<string | undefined>;
}

type Which = 'yours' | 'stuck';

/** The two dots, and the list a count opens under them. */
export class MovesStatus {
  readonly el: HTMLElement;
  private readonly dots: Record<Which, HTMLButtonElement>;
  private readonly list: HTMLElement;
  private moves: readonly ScheduleMove[] = [];
  private open: Which | undefined;

  constructor(private readonly host: MovesHost) {
    this.el = h('div', 'sc-status');
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'Your move');
    this.dots = { yours: this.dot('yours'), stuck: this.dot('stuck') };
    this.list = h('ul', 'sc-status-list');
    this.list.hidden = true;
    this.el.append(this.dots.yours, this.dots.stuck, this.list);
    document.addEventListener('pointerdown', this.away);
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.open) (this.toggle(undefined), e.stopPropagation());
    });
    this.show([]);
  }

  /** A press anywhere else closes the list. */
  private readonly away = (e: Event): void => {
    if (this.open && !this.el.contains(e.target as Node)) this.toggle(undefined);
  };

  /** Stops listening to the page. */
  close(): void {
    document.removeEventListener('pointerdown', this.away);
  }

  private dot(which: Which): HTMLButtonElement {
    const b = h('button', 'sc-dot');
    b.type = 'button';
    b.dataset['which'] = which;
    b.addEventListener('click', () => this.toggle(this.open === which ? undefined : which));
    return b;
  }

  /** Says what waits now; an open list stays open while it still has something. */
  show(moves: readonly ScheduleMove[]): void {
    this.moves = moves;
    const n = { yours: this.of('yours').length, stuck: this.of('stuck').length };
    const words: Record<Which, string> = { yours: 'Waiting on you', stuck: 'Stuck' };
    for (const which of ['yours', 'stuck'] as const) {
      const b = this.dots[which];
      b.className = `sc-dot ${n[which] ? (which === 'stuck' ? 'bad' : 'warn') : 'ok'}`;
      b.replaceChildren(h('i'), document.createTextNode(words[which]), h('b', undefined, String(n[which])));
      b.disabled = !n[which];
      b.title = n[which] ? `Show what is ${which === 'stuck' ? 'stuck' : 'waiting on you'}` : which === 'stuck' ? 'No builder looks stuck' : 'Nothing waits on you';
      b.setAttribute('aria-expanded', String(this.open === which));
    }
    this.toggle(this.open && n[this.open] ? this.open : undefined);
  }

  private of(which: Which): readonly ScheduleMove[] {
    return this.moves.filter((m) => (m.act === 'nudge') === (which === 'stuck'));
  }

  private toggle(which: Which | undefined): void {
    this.open = which;
    for (const w of ['yours', 'stuck'] as const) this.dots[w].setAttribute('aria-expanded', String(w === which));
    this.list.hidden = !which;
    this.list.replaceChildren(...(which ? this.of(which).map((m) => this.row(m)) : []));
  }

  private row(m: ScheduleMove): HTMLElement {
    const li = h('li');
    const what = h('span', 'sc-status-what');
    const key = h(m.url ? 'a' : 'span', 'rm-key', m.key);
    if (m.url && key instanceof HTMLAnchorElement) key.href = m.url;
    what.append(key, document.createTextNode(` ${m.title}: ${m.says}`));
    li.appendChild(what);
    if (m.act === 'nudge' && m.run) {
      const b = h('button', 'sc-act primary', ACT.nudge);
      b.type = 'button';
      const run = m.run;
      b.addEventListener('click', () => {
        b.disabled = true;
        void this.host.nudge(run, m.key).then((why) => {
          b.textContent = why ? 'Not sent' : 'Nudged';
          b.title = why ?? '';
        });
      });
      li.appendChild(b);
    } else if (m.url) {
      const a = h('a', 'sc-act', ACT[m.act]);
      a.href = m.url;
      li.appendChild(a);
    }
    return li;
  }
}
