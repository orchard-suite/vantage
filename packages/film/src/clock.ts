/** A clock at a moment of its own: it stood at `at` when the true one stood at `from`, and runs `slow` times slower. All in milliseconds. */
export interface Clock {
  readonly at: number;
  readonly from: number;
  readonly slow: number;
}

/** Puts `Date` on another clock, for good, and answers how to put it on the next one. It holds nothing from outside itself, since a browser runs its text. */
export function moveDate(clock: Clock): (next: Clock) => void {
  const Real = Date;
  let c = clock;
  const now = (): number => Math.floor(c.at + (Real.now() - c.from) / c.slow);
  globalThis.Date = new Proxy(Real, {
    construct: (t, args: unknown[], to) => Reflect.construct(t, args.length ? args : [now()], to === globalThis.Date ? t : to) as object,
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : (Reflect.get(t, k) as unknown)),
  });
  return (next) => {
    c = next;
  };
}

/** The true time, whatever `Date` was put on. */
export const trueNow = (): number => performance.timeOrigin + performance.now();
