/**
 * A person's door into a hub, for a script that acts as many people: the
 * hub signs each in from the proxy's headers (AUTH_MODE=proxy), so a
 * script needs no token per person. Every write carries an idempotency
 * key, so a write sent twice lands once.
 */

/** One person, signed in by the proxy's headers. */
export class Person {
  constructor(
    readonly hub: string,
    readonly email: string,
    /** Sets this door's idempotency keys apart from another door of the same person's. */
    private readonly keys = email,
    /** The hub's public address, which a write names as its origin; another web process of the same hub answers on its own port. */
    private readonly origin = hub,
  ) {}
  private seq = 0;

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.hub}/api/v1${path}`, {
      method,
      headers: {
        'x-forwarded-user': this.email,
        'x-forwarded-email': this.email,
        origin: this.origin,
        'content-type': 'application/json',
        'idempotency-key': `scenario-${this.keys}-${++this.seq}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${this.email} ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** Sends a file's bytes as the request body, the way an item's file door takes it. */
  async upload(path: string, bytes: Uint8Array<ArrayBuffer>, contentType: string, key: string): Promise<void> {
    const res = await fetch(`${this.hub}/api/v1${path}`, {
      method: 'POST',
      headers: { 'x-forwarded-user': this.email, 'x-forwarded-email': this.email, origin: this.origin, 'content-type': contentType, 'idempotency-key': key },
      body: bytes,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`);
  }

  /** Sends writes a hundred at a time; answers each one's result in order. */
  async batch(actions: readonly Record<string, unknown>[]): Promise<{ status: string; key?: string; line: string }[]> {
    const out: { status: string; key?: string; line: string }[] = [];
    for (let i = 0; i < actions.length; i += 100) {
      const chunk = actions.slice(i, i + 100).map((a) => ({ ...a, key: `scenario-${this.keys}-${++this.seq}` }));
      out.push(...(await this.call<{ results: { status: string; key?: string; line: string }[] }>('POST', '/items/batch', { actions: chunk })).results);
    }
    return out;
  }
}

/** Runs `work` on every one of `xs`, at most `n` at a time, and answers in their order. */
export async function inTurn<T, R>(xs: readonly T[], n: number, work: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await work(xs[i]!, i);
    }
  }));
  return out;
}

/** `xs` in runs of `n`. */
export const chunks = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
