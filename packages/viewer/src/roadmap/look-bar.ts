/**
 * The bar pinned on top of a roadmap (VAN-3036, VAN-3166, VAN-3180): the look
 * switch, the filters the look takes, what waits on the reader, how fresh
 * the page is, and how to read it. It sits above the part that scrolls,
 * so it never scrolls away; a page with a bar of its own takes it in, so
 * the controls cost one row.
 */
import { builderCount, type ScheduleData } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { MovesStatus, type MovesHost } from './moves.ts';
import { clock } from './schedule-card.ts';

/** The looks a bar marks: the three the switch offers, and Ranked, which a work type's Work tab names (VAN-3168). */
export type BarLook = 'plan' | 'schedule' | 'initiatives' | 'ranked' | 'timeline';

/** The looks the switch offers on Orchestrate (VAN-3180, VAN-3211), the running plan first, which the page draws itself: Epics are the initiatives, and Builders is the schedule of the builders. */
export const BAR_LOOKS: readonly { readonly id: BarLook; readonly text: string }[] = [
  { id: 'plan', text: 'Plan' },
  { id: 'schedule', text: 'Builders' },
  { id: 'initiatives', text: 'Epics' },
  { id: 'timeline', text: 'Timeline' },
];

/** How long a read stays fresh before the bar says it is old. */
const FRESH_MS = 2 * 60_000;

export interface BarHost extends MovesHost {
  look(id: BarLook): void;
  filter(program: string | undefined, words: string | undefined): void;
}

export class LookBar {
  readonly el: HTMLElement;
  private readonly seg: HTMLElement;
  private readonly program: HTMLSelectElement;
  private readonly words: HTMLInputElement;
  private readonly fresh: HTMLElement;
  private readonly status: MovesStatus;
  private readonly help: HTMLButtonElement;
  private readonly legend: HTMLElement;
  private readAt = 0;
  private said = '';
  private sched: ScheduleData | undefined;

  constructor(private readonly host: BarHost, on: BarLook, opts: { readonly switch: boolean } = { switch: true }) {
    this.el = h('div', 'rm-bar');
    this.seg = h('div', 'rm-seg');
    this.seg.setAttribute('role', 'group');
    this.seg.setAttribute('aria-label', 'Look');
    for (const o of BAR_LOOKS) {
      const b = h('button', undefined, o.text);
      b.type = 'button';
      b.dataset['look'] = o.id;
      b.addEventListener('click', () => host.look(o.id));
      this.seg.appendChild(b);
    }
    this.program = h('select');
    this.program.setAttribute('aria-label', 'Program');
    this.words = h('input');
    this.words.type = 'search';
    this.words.placeholder = 'Find an item';
    this.words.setAttribute('aria-label', 'Find an item');
    const send = (): void => host.filter(this.program.value || undefined, this.words.value.trim() || undefined);
    this.program.addEventListener('change', () => (send(), this.count()));
    this.words.addEventListener('input', send);
    this.status = new MovesStatus(host);
    this.fresh = h('span', 'rm-fresh');
    this.fresh.setAttribute('aria-live', 'polite');
    // How to read the look: one press away, never a paragraph under the work.
    this.help = h('button', 'rm-help', '?');
    this.help.type = 'button';
    this.help.title = 'How to read this';
    this.help.setAttribute('aria-label', 'How to read this');
    this.legend = h('p', 'rm-legend');
    this.legend.hidden = true;
    this.help.addEventListener('click', () => this.openHelp(this.legend.hidden !== false));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.legend.hidden) (this.openHelp(false), e.stopPropagation());
    });
    // On a list's tab the tabs switch the look, so the bar keeps only the filters and the freshness (VAN-3168).
    this.seg.hidden = !opts.switch;
    // What waits, how fresh, and how to read it stay together at the end, and wrap as one.
    const side = h('div', 'rm-bar-end');
    side.append(this.status.el, this.fresh, this.help);
    this.el.append(this.seg, this.program, this.words, side, this.legend);
    this.show(on);
  }

  /** Opens the find on words the page's address kept. */
  find(text: string): void {
    this.words.value = text;
  }

  /** Puts the bar into a page's own bar, after what that bar holds, so the controls take one row. */
  joinInto(at: HTMLElement): void {
    this.el.classList.add('joined');
    at.appendChild(this.el);
  }

  /** Stops listening to the page. */
  close(): void {
    this.status.close();
  }

  private openHelp(on: boolean): void {
    this.legend.hidden = !on;
    this.help.setAttribute('aria-expanded', String(on));
  }

  /** The words of how to read the look on now; none hides the button. */
  explain(text: string | undefined): void {
    this.legend.textContent = text ?? '';
    this.help.hidden = !text;
    if (!text) this.openHelp(false);
  }

  /** Marks the look on, and shows only the filters it takes. */
  show(on: BarLook): void {
    for (const b of this.seg.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset['look'] === on));
    const filters = on !== 'timeline';
    this.program.hidden = !filters || this.program.options.length < 3;
    this.words.hidden = !filters;
    this.status.el.hidden = !filters;
  }

  /** Fills the program filter and the freshness from a schedule just read. */
  read(d: ScheduleData, on: BarLook): void {
    const kept = this.program.value;
    const names = d.programs.map((p) => [p.id, p.name] as const);
    const option = (value: string, text: string): HTMLOptionElement => Object.assign(h('option', undefined, text), { value });
    this.program.replaceChildren(option('', 'Every program'), ...names.map(([id, name]) => option(id, name)));
    this.program.value = names.some(([id]) => id === kept) ? kept : '';
    this.sched = d;
    this.readAt = Date.parse(d.now);
    this.status.show(d.moves);
    this.show(on);
    this.count();
  }

  /** Counts the builders in the programs the filter shows, each once. */
  private count(): void {
    const d = this.sched;
    if (!d) return;
    const { working } = builderCount(d, this.program.value || undefined);
    this.said = `${working} at work`;
    this.tick();
  }

  /** Says the timeline's freshness, which reads no schedule. */
  readNow(): void {
    this.said = '';
    this.sched = undefined;
    this.readAt = Date.now();
    this.tick();
  }

  /** Says again how old the read is; the page calls it on its own minute. */
  tick(): void {
    const old = Date.now() - this.readAt > FRESH_MS;
    this.fresh.classList.toggle('stale', old);
    const at = clock(new Date(this.readAt).toISOString());
    this.fresh.title = `${old ? 'Not live' : 'Live'}, read at ${at}`;
    this.fresh.replaceChildren(h('i'), document.createTextNode([old ? 'Not live' : '', this.said, at].filter(Boolean).join(' · ')));
  }
}
