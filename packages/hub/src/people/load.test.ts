/** A person's load (VAN-3088): open work mirrored or native, pace from the day each item finished, Jira's close day for a mirrored ticket, shown on the Desk and, to those who may read it (VAN-3094), in analytics. */
import { describe, expect, test } from 'bun:test';
import { f, seeded, ticket, who } from '../sources/mirror-kit.ts';
import { LOAD_MIN, loadOf, loadsOf } from './load.ts';
import { mine } from '../tracking/mine.ts';
import { analyticsOf, lensOf, zoomOf } from '../analytics/read.ts';

const DAY = 86_400_000;
const ago = (days: number): string => new Date(Date.now() - days * DAY).toISOString();
const done = (key: string, closedDaysAgo: number, login = 'acct-ada') => ticket(key, { fields: { 'Issue Type': f('Task'), Status: f('Done'), Assignee: who(login), Priority: f('High') }, resolved: ago(closedDaysAgo), updated: ago(closedDaysAgo) });
const open = (key: string, login = 'acct-ada') => ticket(key, { fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: who(login), Priority: f('High') } });

describe("a person's load", () => {
  test('counts mirrored open work, and paces it by the day Jira closed each ticket, not the day it was mirrored', async () => {
    const s = await seeded();
    await s.push([...Array.from({ length: 10 }, (_, i) => open(`SHOP-${i + 1}`)), done('SHOP-20', 10), done('SHOP-21', 30), done('SHOP-22', 400), open('SHOP-30', 'acct-bob')]);
    const loads = await loadsOf(s.t.ctx.db, s.ada.principal.orgId, new Date());
    const ada = loads.find((l) => l.email === 'ada@example.com')!;
    // Ten open, all mirrored; two finished inside the ninety days, the one closed a year ago is not pace.
    expect(ada).toMatchObject({ open: 10, mirrored: 10, finished: 2 });
    expect(ada.window).toBeCloseTo(90 / 7, 5);
    expect(ada.weeks).toBeCloseTo(10 / (2 / (90 / 7)), 5);
    expect(ada.over).toBe(true);
    expect(loads.find((l) => l.email === 'bob@example.com')).toMatchObject({ open: 1, finished: 0, weeks: null, over: false });
    // The heaviest comes first.
    expect(loads[0]!.email).toBe('ada@example.com');
    // The person reads it in the Inbox; analytics shows everyone in the space, and under Mine only the reader's own; no one is raised an insight.
    expect((await mine(s.t.ctx, s.ada.principal)).load).toMatchObject({ open: 10, mirrored: 10, over: true });
    const z = await zoomOf(s.t.ctx, s.ada.principal, s.mirror);
    expect((await analyticsOf(s.t.ctx, s.ada.principal, z, lensOf(undefined))).load.map((l) => [l.email, l.open])).toEqual([['ada@example.com', 10], ['bob@example.com', 1]]);
    expect((await analyticsOf(s.t.ctx, s.ada.principal, z, lensOf('mine'))).load.map((l) => l.email)).toEqual(['ada@example.com']);
    expect((await s.t.ctx.db.query<{ n: number }>("select count(*)::int as n from items where labels ->> 'detector' = 'owner-load'"))[0]!.n).toBe(0);
  });

  test('is over past eight open and eight weeks, or past eight open with none finished', () => {
    const at = (open: number, finished: number) => loadOf({ userId: 'u', name: 'ada@example.com', email: 'ada@example.com', open, mirrored: 0, finished }, 10);
    expect([at(LOAD_MIN, 0).over, at(LOAD_MIN + 1, 0).over, at(20, 30).over, at(20, 20).over]).toEqual([false, true, false, true]);
  });
});
