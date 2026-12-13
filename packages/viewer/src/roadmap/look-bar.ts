/**
 * The bar pinned on top of a roadmap (VAN-3036, VAN-3166): the look
 * switch, the filters the look takes, and how fresh the page is. It sits
 * above the part that scrolls, so it never scrolls away.
 */
import { builderCount, type ScheduleData } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { clock } from './schedule-card.ts';

/** The looks the switch offers. */
export type BarLook = 'schedule' | 'ranked' | 'timeline';

export const BAR_LOOKS: readonly { readonly id: BarLook; readonly text: string }[] = [
  { id: 'schedule', text: 'Schedule' },
  { id: 'ranked', text: 'Ranked' },
  { id: 'timeline', text: 'Timeline' },
];

/** How long a read stays fresh before the bar says it is old. */
const FRESH_MS = 2 * 60_000;

export interface BarHost {
  look(id: BarLook): void;
  filter(program: string | undefined, words: string | undefined): void;
}

export class LookBar {
  readonly el: HTMLElement;
  private readonly seg: HTMLElement;
  private readonly program: HTMLSelectElement;
  private readonly words: HTMLInputElement;
  private readonly fresh: HTMLElement;
  private readAt = 0;
  private said = '';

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
    this.program.addEventListener('change', send);
    this.words.addEventListener('input', send);
    this.fresh = h('span', 'rm-fresh');
    this.fresh.setAttribute('aria-live', 'polite');
    // On a list's tab the tabs switch the look, so the bar keeps only the filters and the freshness (VAN-3168).
    this.seg.hidden = !opts.switch;
    this.el.append(this.seg, this.program, this.words, this.fresh);
    this.show(on);
  }

  /** Marks the look on, and shows only the filters it takes. */
  show(on: BarLook): void {
    for (const b of this.seg.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset['look'] === on));
    const filters = on !== 'timeline';
    this.program.hidden = !filters || this.program.options.length < 3;
    this.words.hidden = !filters;
  }

  /** Fills the program filter and the freshness from a schedule just read. */
  read(d: ScheduleData, on: BarLook): void {
    const kept = this.program.value;
    const names = d.programs.map((p) => [p.id, p.name] as const);
    const option = (value: string, text: string): HTMLOptionElement => Object.assign(h('option', undefined, text), { value });
    this.program.replaceChildren(option('', 'Every program'), ...names.map(([id, name]) => option(id, name)));
    this.program.value = names.some(([id]) => id === kept) ? kept : '';
    const { working, stuck } = builderCount(d);
    this.said = [`${working} builder${working === 1 ? '' : 's'} at work`, stuck ? `${stuck} ${stuck === 1 ? 'looks' : 'look'} stuck` : ''].filter(Boolean).join(' · ');
    this.readAt = Date.parse(d.now);
    this.show(on);
    this.tick();
  }

  /** Says the timeline's freshness, which reads no schedule. */
  readNow(): void {
    this.said = '';
    this.readAt = Date.now();
    this.tick();
  }

  /** Says again how old the read is; the page calls it on its own minute. */
  tick(): void {
    const old = Date.now() - this.readAt > FRESH_MS;
    this.fresh.classList.toggle('stale', old);
    this.fresh.replaceChildren(h('i'), document.createTextNode([old ? 'Not live' : 'Live', this.said, `read at ${clock(new Date(this.readAt).toISOString())}`].filter(Boolean).join(' · ')));
  }
}
