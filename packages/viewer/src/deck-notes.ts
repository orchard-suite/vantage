/**
 * The presenter's panel under a deck's slide (VAN-3033): the slide's
 * speaker notes, the next slide to click through to, and the time since
 * the deck opened, restarted with a click. The panel folds from the slide
 * bar and the choice is remembered; present mode and a phone leave it out,
 * since the room sees that screen. The clock changes its words once a
 * second; nothing on it moves.
 */
import { atEnd } from './life.ts';
import { button, h, iconButton } from './dom.ts';
import { recall, remember } from './storage.ts';

const KEY = 'vantage:deck-notes';

/** "4:12" for under an hour, "1:04:12" past it. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>()]*[^\s<>().,:;!?'"]/g;

/** Notes as the presenter reads them: their words as written, with each web address, bare or as `[words](address)`, a link that opens beside the deck. */
export function linked(text: string): (string | HTMLAnchorElement)[] {
  const out: (string | HTMLAnchorElement)[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const a = h('a', undefined, m[1] ?? m[0]);
    a.href = m[2] ?? m[0];
    a.target = '_blank';
    a.rel = 'noopener';
    out.push(a);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export class SpeakerPanel {
  readonly el = h('section', 'v-speaker');
  /** The bar's button that folds the panel. */
  readonly toggle: HTMLButtonElement;
  private readonly notes = h('p', 'v-speaker-notes');
  private readonly next = h('div', 'v-speaker-next');
  private readonly time = h('b', 'v-speaker-time');
  private started = Date.now();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly goNext: () => void) {
    atEnd(() => this.stop());
    this.el.setAttribute('aria-label', 'Speaker notes');
    const col = (label: string, body: HTMLElement, cls: string): HTMLElement => {
      const d = h('div', cls);
      d.append(h('h3', 'v-speaker-h', label), body);
      return d;
    };
    const restart = button('Restart', () => this.restart(), 'Start the clock again from zero', 'v-link');
    const time = h('div');
    time.append(this.time, restart);
    this.el.append(col('Speaker notes', this.notes, 'v-speaker-col'), col('Next', this.next, 'v-speaker-col v-speaker-nx'), col('Time', time, 'v-speaker-col v-speaker-tm'));
    this.toggle = iconButton('notes', 'Speaker notes', () => this.setShown(this.el.hidden !== false), 'v-btn v-icon-btn v-speaker-btn');
    this.setShown(recall(KEY) !== 'hidden', false);
  }

  /** Shows a slide's notes and the next slide's picture; `next` is undefined on the last slide. */
  show(notes: string | undefined, next: HTMLElement | undefined, nextTitle: string | undefined): void {
    this.notes.replaceChildren(...linked(notes?.trim() || 'No notes on this slide.'));
    this.notes.classList.toggle('none', !notes?.trim());
    if (next) {
      // The same frame comes back turned to the next slide; it stays where it is, so it never blanks.
      let b = this.next.querySelector<HTMLButtonElement>('.v-speaker-thumb');
      if (!b) {
        b = h('button', 'v-speaker-thumb');
        b.type = 'button';
        b.addEventListener('click', this.goNext);
        this.next.replaceChildren(b);
      }
      if (next.parentNode !== b) b.replaceChildren(next);
      b.title = `Next: ${nextTitle ?? 'the next slide'}`;
      b.setAttribute('aria-label', b.title);
    } else this.next.replaceChildren(h('span', 'v-speaker-end', 'This is the last slide.'));
    if (!this.timer) this.start();
  }

  /** The deck closed: the clock stops, and starts again from zero when one opens. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private start(): void {
    this.started = Date.now();
    this.tick();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  private restart(): void {
    this.started = Date.now();
    this.tick();
  }

  private tick(): void {
    this.time.textContent = clock((Date.now() - this.started) / 1000);
  }

  private setShown(on: boolean, save = true): void {
    this.el.hidden = !on;
    this.toggle.setAttribute('aria-pressed', String(on));
    if (save) remember(KEY, on ? 'shown' : 'hidden');
  }
}
