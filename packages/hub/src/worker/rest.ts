/**
 * How the worker's loops rest (VAN-3123 point 7). Each is a pass that runs
 * when it is woken (a notice that something it follows moved), when its
 * own next due time comes (the earliest moment what it keeps changes with
 * the clock alone), or on a slow safety pass that catches a notice that
 * never came. A wake during a pass makes one more pass, never one for
 * each wake, and two passes are never closer than the loop's gap. The
 * clock is given, so a test moves it by hand.
 */

/** The time, and a timer on it. */
export interface Clock {
  now(): number;
  /** Calls `fn` once `ms` have passed; answers the cancel. */
  after(ms: number, fn: () => unknown): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const t = setTimeout(fn, Math.max(0, ms));
    return () => clearTimeout(t);
  },
};

/** How long a pass that failed waits before it runs again, at least its gap and at most its safety. */
const FAILED_MS = 5_000;

export interface PassOptions {
  readonly clock: Clock;
  /** The least time from one pass's start to the next. */
  readonly gapMs: number;
  /** The most time from one pass's end to the next: a notice that was lost is caught then. */
  readonly safetyMs: number;
  /** One pass. Answers when it is next due by itself, as a time on the clock, or nothing. */
  readonly run: () => Promise<number | undefined>;
  readonly failed: (err: unknown) => void;
}

export class Pass {
  private cancel: (() => void) | undefined;
  /** When the armed timer fires. */
  private armedAt = Infinity;
  /** The earliest time a wake asked for while a pass ran. */
  private asked = Infinity;
  private running: Promise<void> | undefined;
  private startedAt = -Infinity;
  private on = false;

  constructor(private readonly o: PassOptions) {}

  start(): void {
    this.on = true;
    this.soon(this.o.clock.now());
  }

  /** Something it follows moved: a pass as soon as the gap allows. */
  wake(): void {
    this.soon(this.o.clock.now());
  }

  /** A pass no later than `at`, and no sooner than the gap allows. */
  soon(at: number): void {
    if (!this.on) return;
    if (this.running) this.asked = Math.min(this.asked, at);
    else this.arm(at);
  }

  /** Stops it, and waits for a pass that runs. */
  async stop(): Promise<void> {
    this.on = false;
    this.cancel?.();
    this.cancel = undefined;
    this.armedAt = Infinity;
    await this.running;
  }

  /** The pass that runs now, if one does. */
  idle(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private arm(at: number): void {
    const when = Math.max(at, this.startedAt + this.o.gapMs);
    if (when >= this.armedAt) return;
    this.cancel?.();
    this.armedAt = when;
    this.cancel = this.o.clock.after(when - this.o.clock.now(), () => this.fire());
  }

  private fire(): Promise<void> | undefined {
    this.cancel = undefined;
    this.armedAt = Infinity;
    if (!this.on || this.running) return undefined;
    const { clock, run, failed, gapMs, safetyMs } = this.o;
    this.startedAt = clock.now();
    this.asked = Infinity;
    this.running = (async () => {
      let next: number;
      try {
        next = Math.min((await run()) ?? Infinity, clock.now() + safetyMs);
      } catch (err) {
        failed(err);
        next = clock.now() + Math.min(safetyMs, Math.max(gapMs, FAILED_MS));
      }
      this.running = undefined;
      this.arm(Math.min(next, this.asked));
    })();
    return this.running;
  }
}
