/**
 * Going back in time on the timeline (VAN-3051). As the reader nears the
 * first day drawn, it takes in another stretch of the finished work held,
 * and when none is held before it, reads the page before. A press on the
 * button in the bar under the timeline does the same for a reader with no
 * sideways scroll. It draws only as far as the reader went, so a roadmap
 * with years behind it opens as fast as a new one.
 */
import { pastEdge, roadmapWindow, type RoadmapData } from '@vantage/layout/core';

/** Where the last timeline was drawn: its first day, and the pixels to a day. */
export interface Placed {
  readonly start: number;
  readonly day: number;
}

/** How close to the first day, in pixels, a reader is before the days before it come in. */
const NEAR = 120;
/** The least days one step back takes in. */
const LEAST = 14;
/** How many pages it reads to fill the first screen, before the reader has asked for any. */
const AHEAD = 3;

export interface EarlierHost {
  readonly body: HTMLElement;
  data(): RoadmapData | undefined;
  /** The timeline on show, when one is. */
  placed(): Placed | undefined;
  /** Reads the page before what is held; none when this mount cannot. */
  read?(): Promise<void>;
  /** Draws again, moved back by this many days when the reader asked to see them. */
  draw(back?: number): void;
  say(text: string): void;
}

/** Brings the days in view down to their first bar, when the reader stands below every one of them. */
function reveal(body: HTMLElement): void {
  const view = body.getBoundingClientRect();
  const bars = [...body.querySelectorAll('.rm-span')].map((b) => b.getBoundingClientRect()).filter((r) => r.right > view.left && r.left < view.right);
  if (!bars.length || bars.some((r) => r.bottom > view.top && r.top < view.bottom)) return;
  const top = Math.min(...bars.map((r) => r.top));
  body.scrollTop += top - view.top - view.height / 4;
}

export class Earlier {
  /** The day the reader went back to; none before the first draw. */
  since: number | undefined;
  /** A page is being read. */
  busy = false;
  private ahead = AHEAD;
  private readonly stop = new AbortController();

  constructor(private readonly host: EarlierHost) {
    const opts = { passive: true, signal: this.stop.signal } as const;
    host.body.addEventListener('scroll', () => void this.near(), opts);
    // A reader's own hand is what a long read waits for.
    for (const kind of ['wheel', 'pointerdown', 'keydown', 'touchmove'] as const) host.body.addEventListener(kind, () => ((this.ahead = AHEAD), void this.near()), opts);
  }

  close(): void {
    this.stop.abort();
  }

  /** Starts over on today, for a different set of items. */
  reset(): void {
    this.since = undefined;
    this.ahead = AHEAD;
  }

  /** Before the first draw: a stretch of the past is there to scroll into, when some is held. */
  open(data: RoadmapData, day: number): void {
    if (this.since !== undefined) return;
    const { start } = roadmapWindow(data);
    this.since = Math.min(start, Math.max(pastEdge(data), start - this.step(day)));
  }

  /** Whether there is work before the first day drawn. */
  has(data: RoadmapData, start: number): boolean {
    return pastEdge(data) < start || (data.past !== undefined && this.host.read !== undefined);
  }

  /** Reads the page before what is held, for a shelf of finished work that is a list and has no days to scroll. */
  async page(): Promise<void> {
    if (this.busy || !this.host.data()?.past || !this.host.read) return;
    this.busy = true;
    this.host.draw();
    try {
      await this.host.read();
    } catch (err) {
      this.host.say(err instanceof Error ? err.message : 'The earlier work could not be read.');
    }
    this.busy = false;
    this.host.draw();
  }

  private step(day: number): number {
    return Math.max(LEAST, Math.ceil(this.host.body.clientWidth / day));
  }

  /** Takes in the days before the first one when the reader is near it, or pressed for them. */
  async near(pressed = false): Promise<void> {
    const { body } = this.host;
    const [data, at] = [this.host.data(), this.host.placed()];
    // A drag on the strip below holds its place until it ends: a draw under it would drop it.
    if (!data || !at || this.busy || (!pressed && (body.scrollLeft > NEAR || body.dataset['drag']))) return;
    const edge = pastEdge(data);
    if (edge < at.start) {
      const step = this.step(at.day);
      this.since = Math.max(edge, at.start - step);
      this.host.draw(pressed ? (step * 3) / 4 : undefined);
      if (pressed) reveal(body);
      return;
    }
    if (!data.past || !this.host.read || (!pressed && this.ahead <= 0)) return;
    if (!pressed) this.ahead--;
    this.busy = true;
    if (pressed) this.host.draw();
    try {
      await this.host.read();
      this.busy = false;
    } catch (err) {
      this.busy = false;
      this.ahead = 0;
      this.host.draw();
      return this.host.say(err instanceof Error ? err.message : 'The earlier work could not be read.');
    }
    // The page may stand on the day already drawn, so a press goes on until it shows an earlier one.
    const now = this.host.data();
    if (pressed && now && pastEdge(now) < at.start) return this.near(true);
    this.host.draw();
    if (pressed && now?.past) return this.near(true);
  }
}
