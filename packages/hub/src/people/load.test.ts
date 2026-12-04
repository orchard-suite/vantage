/** A person's load (VAN-3088): open work mirrored or native, pace from the day each item finished, Jira's close day for a mirrored ticket, shown on the Desk and, to those who may read it (VAN-3094), in analytics. */
import { describe, expect, test } from 'bun:test';
import { f, seeded, ticket, who } from '../sources/mirror-kit.ts';
import { LOAD_MIN, loadOf, loadsOf, loadText } from './load.ts';
import { mine, mineText } from '../tracking/mine.ts';
import { deskQueue } from '../desk/queue.ts';
import { deskBody } from '../web/desk-page.ts';
import { analyticsOf, lensOf, zoomOf } from '../analytics/read.ts';
import { analyticsText } from '../analytics/text.ts';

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
  });

  test('is over past eight open and eight weeks, or past eight open with none finished', () => {
    const at = (open: number, finished: number) => loadOf({ userId: 'u', name: 'ada@example.com', email: 'ada@example.com', open, mirrored: 0, finished }, 10);
    expect(at(LOAD_MIN, 0).over).toBe(false);
    expect(at(LOAD_MIN + 1, 0).over).toBe(true);
    expect(at(20, 30).over).toBe(false);
    expect(at(20, 20).over).toBe(true);
    expect(loadText(at(20, 20))).toBe('20 open, 2 finished a week, about 10 weeks of work');
    expect(loadText(at(9, 0))).toBe('9 open, none finished in 10 weeks');
  });

  test('the person reads it on the Desk; an org admin reads everyone in the workspace in analytics, and no one is raised an insight', async () => {
    const s = await seeded();
    await s.push([...Array.from({ length: 9 }, (_, i) => open(`SHOP-${i + 1}`)), open('SHOP-30', 'acct-bob')]);
    const m = await mine(s.t.ctx, s.ada.principal);
    expect(m.load).toMatchObject({ open: 9, mirrored: 9, over: true });
    expect(mineText(m)).toContain('Your load: 9 open (9 mirrored), none finished in');
    expect(deskBody({ desk: deskQueue({ mine: m, proposals: new Set(), insights: new Set(), mentions: [], unreported: [], unproven: [], freed: [], names: (x) => x }), mine: m, floor: { working: [], stopped: [], reader: 'u' }, tab: 'all', stage: '', names: (x) => x })).toContain('<p class="dq-load over"');
    const z = await zoomOf(s.t.ctx, s.ada.principal, s.mirror);
    const a = await analyticsOf(s.t.ctx, s.ada.principal, z, lensOf(undefined));
    expect(a.load.map((l) => [l.email, l.open, l.over])).toEqual([['ada@example.com', 9, true], ['bob@example.com', 1, false]]);
    expect(analyticsText(a)).toContain('## Load, open now (2)');
    // Under Mine, only the reader's own.
    expect((await analyticsOf(s.t.ctx, s.ada.principal, z, lensOf('mine'))).load.map((l) => l.email)).toEqual(['ada@example.com']);
    const insights = await s.t.ctx.db.query<{ n: number }>("select count(*)::int as n from items where labels ->> 'detector' = 'owner-load'");
    expect(insights[0]!.n).toBe(0);
  });
});
