/**
 * The preview hub's time (VAN-3095): the organization's expected hours,
 * categories, and the programs' charge lines; Ada's last week filled and
 * this week partly filled, with one day short; and planned time from the
 * time system beside it. Ada's held items give the suggestions.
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
`;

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
    if (i === 2) entries.push({ day, category: 'admin', hours: 0.5 });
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
}
