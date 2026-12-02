/**
 * The preview hub's time (VAN-3095): the organization's expected hours,
 * categories, and the programs' charge lines; Ada's last week filled and
 * this week partly filled, with one day short; and planned time from the
 * time system beside it. Ada's held items give the suggestions. Weeks
 * go to a stand-in for the organization's endpoint, which accepts them;
 * last week's was approved through its callback.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { dayOf } from '../packages/hub/src/day.ts';
import { replacePlanned } from '../packages/hub/src/time/planned.ts';
import { addDays, weekOf } from '../packages/hub/src/time/sheet.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const SETTINGS = `expected: { sun: 0, mon: 8, tue: 8, wed: 8, thu: 8, fri: 8, sat: 0 }
categories:
  - { id: meetings, name: Meetings }
  - { id: admin, name: Administration }
  - { id: leave, name: Leave, line: { project: Leave, task: Paid time off, code: PTO, project-id: P-900, service-item: Leave } }
charge-lines:
  beacon:
    - { id: build, project: Beacon platform, task: Build, code: '4100', project-id: P-210, service-item: Engineering }
    - { id: support, project: Beacon platform, task: Support, code: '4150', project-id: P-210, service-item: Support }
  comet:
    - { id: build, project: Comet rollout, task: Build, code: '4300', project-id: P-305, service-item: Engineering }
submit: { on: true, endpoint: 'https://time.example.com/vantage' }
`;

/** The callback of the last week the stand-in took, so the seed can approve it as the time system would. */
let lastCallback: { url: string; token: string } | undefined;

/** A stand-in for the organization's time endpoint: it accepts every week (VAN-3096). The preview reaches nothing else. */
export const timeEndpoint: typeof fetch = Object.assign(
  async (input: string | URL | Request, init?: RequestInit) => {
    if (typeof init?.body === 'string') lastCallback = (JSON.parse(init.body) as { callback?: { url: string; token: string } }).callback;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith('https://time.example.com/')) return new Response('no network in the preview', { status: 599 });
    return new Response(JSON.stringify({ status: 'accepted', ref: `TS-${1000 + Math.floor(Math.random() * 9000)}` }), { status: 200, headers: { 'content-type': 'application/json' } });
  },
  { preconnect: () => undefined },
);

export async function seedTime(t: TestApp, call: Call, ada: { headers: Record<string, string>; id: string }, keys: readonly string[]): Promise<void> {
  await call(ada.headers, 'POST', '/text/write', { writes: [{ address: 'time', text: SETTINGS }] });
  const today = dayOf();
  const sunday = weekOf(today);
  const last = addDays(sunday, -7);
  const week = (start: string, upTo: string): string[] => [1, 2, 3, 4, 5].map((n) => addDays(start, n)).filter((d) => d < upTo);
  const entries: Record<string, unknown>[] = [];
  for (const [i, day] of week(last, today).entries()) {
    entries.push({ day, item: keys[0], hours: 5, line: 'beacon/build', note: 'Queue read and the Floor card' });
    entries.push({ day, category: 'meetings', program: 'beacon', hours: 1 });
    entries.push({ day, item: keys[12], hours: i === 4 ? 2 : 1.5 });
    if (i === 2) entries.push({ day, category: 'admin', program: 'comet', hours: 0.5 });
  }
  // This week: Monday full, Tuesday short; the rest is today and what Vantage suggests.
  const [mon, tue] = week(sunday, '9999-12-31');
  if (mon! < today) entries.push({ day: mon, item: keys[0], hours: 6, line: 'beacon/build' }, { day: mon, category: 'meetings', program: 'beacon', hours: 2 });
  if (tue! < today) entries.push({ day: tue, item: keys[13], hours: 3.5, line: 'beacon/support' }, { day: tue, category: 'leave', hours: 2 });
  await call(ada.headers, 'POST', '/time/entries', { entries });
  // The time system's plan for both weeks, as its reader would replace them.
  const planned = [...week(last, '9999-12-31'), ...week(sunday, '9999-12-31')].flatMap((day) => [
    { userId: ada.id, day, project: 'Beacon platform', task: 'Build', hours: 6 },
    { userId: ada.id, day, project: 'Comet rollout', task: 'Build', hours: 2 },
  ]);
  await replacePlanned(t.ctx.db, DEFAULT_ORG, last, addDays(sunday, 7), planned);
  // Last week went in and the time system approved it through the callback.
  await call(ada.headers, 'POST', '/time/submit', { day: last });
  const cb = lastCallback!;
  await t.json(new URL(cb.url).pathname, { method: 'POST', headers: { authorization: `Bearer ${cb.token}` }, body: JSON.stringify({ status: 'approved' }) });
}
