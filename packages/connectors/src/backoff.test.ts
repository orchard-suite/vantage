import { expect, test } from 'bun:test';
import { BACKOFF, namedWait, siteFetch } from './backoff.ts';
import { memoryLogger, type FetchLike } from './connector.ts';

const fast = { ...BACKOFF, baseMs: 5, capMs: 20 };

/** A site that answers each status in turn, then 200; it records when each ask arrived. */
function site(statuses: number[], headers: Record<string, string> = {}) {
  const at: number[] = [];
  const fetch: FetchLike = async () => {
    at.push(Date.now());
    const status = statuses.shift() ?? 200;
    return new Response(status === 200 ? '{}' : 'busy', { status, headers: status === 200 ? {} : headers });
  };
  return { fetch, at };
}

test('a busy site is waited out as it names, or by doubling waits, and the answer after the last retry is what the caller sees', async () => {
  // the wait it names: Retry-After in seconds or as a date, the reset time, or the beta header
  {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const r = (h: Record<string, string>): Response => new Response(null, { status: 429, headers: h });
    expect(namedWait(r({ 'retry-after': '3' }), now)).toBe(3000);
    expect(namedWait(r({ 'retry-after': 'Tue, 01 Dec 2026 10:00:05 GMT' }), now)).toBe(5000);
    expect(namedWait(r({ 'x-ratelimit-reset': '2026-12-01T10:00:07Z' }), now)).toBe(7000);
    expect(namedWait(r({ 'beta-retry-after': '2' }), now)).toBe(2000);
    expect(namedWait(r({}), now)).toBeUndefined();
  }
  // a 429 and a 503 are asked again, and the answer after is the one the caller sees
  {
    const s = site([429, 503], { 'retry-after': '0' });
    const res = await siteFetch(s.fetch, 'https://a.example.com', { log: memoryLogger() }, fast)('https://a.example.com/x');
    expect(res.status).toBe(200);
    expect(s.at.length).toBe(3);
  }
  // with no wait named, each wait doubles, and after the last retry the busy answer stands
  {
    const s = site([429, 429, 429, 429]);
    const log = memoryLogger();
    const res = await siteFetch(s.fetch, 'https://b.example.com', { log }, { ...fast, retries: 3 })('https://b.example.com/x');
    expect(res.status).toBe(429);
    expect(s.at.length).toBe(4);
    const waits = log.records.map((l) => Number(l.fields?.['waitMs']));
    expect(waits.length).toBe(3);
    // Jitter keeps each within 0.7 to 1.3 of 5, 10, then 20 ms.
    expect(waits.every((w, i) => w >= Math.floor(5 * 2 ** i * 0.7) && w <= Math.ceil(5 * 2 ** i * 1.3))).toBe(true);
  }
});

test('a run stopped while it waits on a busy site ends at once', async () => {
  const s = site([429], { 'retry-after': '600' });
  const stop = new AbortController();
  const asked = siteFetch(s.fetch, 'https://d.example.com', { log: memoryLogger(), signal: stop.signal }, fast)('https://d.example.com/x');
  setTimeout(() => stop.abort(new Error('connector run exceeded 7200s')), 10);
  await expect(asked).rejects.toThrow('exceeded 7200s');
});

