import { afterEach, describe, expect, test } from 'bun:test';
import { itemPage, testApp, workPage, type TestApp } from '../testing.ts';
import type { WorkView } from '../web/work-page.ts';
import { dayOf } from '../day.ts';
import { kindOutline, itemOutline } from '../text/items.ts';
import { addDays, dueOf, newlyDue } from './due.ts';
import { kindOf } from './kinds.ts';
import { parseDocumentText } from '@vantage/model';
import { find, get } from './read.ts';
import { move, put } from './write.ts';

describe('which kinds read a due date', () => {
  test('every kind carries a start day and a due day, whether or not it names them (VAN-3140)', () => {
    for (const yaml of ['title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n', 'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item }\nviews: []\n']) {
      const def = kindOf(parseDocumentText(yaml).document!)!;
      expect(def.labels.filter((l) => l.name === 'start' || l.name === 'due').map((l) => [l.name, l.type]).sort()).toEqual([['due', 'date'], ['start', 'date']]);
    }
  });

  test('overdue is before today, due soon is today through the window, and done or parked is neither', () => {
    const today = '2026-12-30';
    expect(addDays(today, 3)).toBe('2027-01-02');
    expect(dueOf({ due: '2026-12-29' }, 'in-progress', today, 3)).toEqual({ date: '2026-12-29', overdue: true, soon: false });
    expect(dueOf({ due: today }, 'not-started', today, 3)).toEqual({ date: today, overdue: false, soon: true });
    expect(dueOf({ due: '2027-01-02' }, 'not-started', today, 3)?.soon).toBe(true);
    expect(dueOf({ due: '2027-01-03' }, 'not-started', today, 3)).toEqual({ date: '2027-01-03', overdue: false, soon: false });
    expect(dueOf({ due: '2026-12-29' }, 'done', today, 3)).toEqual({ date: '2026-12-29', overdue: false, soon: false });
    expect(dueOf({}, 'in-progress', today, 3)).toBeUndefined();
  });
});

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function seeded() {
  const t = await testApp();
  opened.push(t);
  const me = await t.bearer('author');
  const p = me.principal;
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const today = dayOf();
  // AUTH-1 just became overdue, AUTH-2 has been for days, AUTH-3 and AUTH-5 are due soon, AUTH-4 just came into the window, AUTH-6 is later, and AUTH-7 is dropped.
  for (const [i, days] of [-1, -5, 0, 3, 1, 4, -1].entries()) await put(t.ctx, p, { kind: 'SW', title: `Task ${i + 1}`, labels: { due: addDays(today, days) } }, `p${i}`);
  await move(t.ctx, p, 'AUTH-7', { to: 'dropped', note: 'Not needed.' }, 'm1');
  return { t, me, p, ws, today };
}

describe('due soon and overdue in the hub', () => {
  test('a list answers due=overdue and due=soon, and each row and card carries its due date', async () => {
    const { t, me, p, today } = await seeded();
    expect((await find(t.ctx, p, { kinds: ['SW'], due: 'overdue' })).rows.map((r) => r.key).sort()).toEqual(['AUTH-1', 'AUTH-2']);
    expect((await find(t.ctx, p, { kinds: ['SW'], due: 'soon' })).rows.map((r) => r.key).sort()).toEqual(['AUTH-3', 'AUTH-4', 'AUTH-5']);
    const over = await t.json('/api/v1/items?kind=SW&due=overdue&fields=due', { headers: me.headers });
    expect(over.body['total']).toBe(2);
    expect((over.body['rows'] as { due: { overdue: boolean } }[]).every((r) => r.due.overdue)).toBe(true);
    expect((await t.json('/api/v1/items?due=late', { headers: me.headers })).status).toBe(400);
    const [c] = await get(t.ctx, p, ['AUTH-1']);
    expect(c && 'card' in c ? c.card.due : undefined).toEqual({ date: addDays(today, -1), overdue: true, soon: false });
    expect(await itemOutline(t.ctx, p, 'AUTH-1')).toContain(`due: ${addDays(today, -1)}, overdue`);
  });

  test("the kind's outline counts its overdue items and lists them as a part", async () => {
    const { t, p } = await seeded();
    const outline = await kindOutline(t.ctx, p, 'SW', undefined);
    expect(outline).toContain('due: 2 overdue (author/work/shop-work#overdue), 3 due within 3 days (author/work/shop-work#due-soon)');
    const part = await kindOutline(t.ctx, p, 'SW', 'overdue');
    expect(part).toContain('AUTH-1');
    expect(part).toContain('OVERDUE');
    expect(part).not.toContain('AUTH-3');
  });

  test('the Work tab marks overdue items and filters by them', async () => {
    const { t, me, ws } = await seeded();
    const pills = (w: WorkView) => (w.list?.source.rows ?? []).flatMap((r) => Object.values(r.cells)).filter((c) => c.kind === 'pill' && c.tone === 'bad');
    const all = await workPage(t, `/w/${ws}?tab=work&kind=SW&view=list`, me.headers);
    expect(all.filter.menus.find((m) => m.label === 'Any due date')?.items.map((i) => i.label)).toContain('Overdue 2');
    expect(all.facts.map((f) => f.text)).toContain('2 overdue');
    expect(pills(all).length).toBe(2);
    const over = await workPage(t, `/w/${ws}?tab=work&kind=SW&view=list&due=overdue`, me.headers);
    expect(over.list?.source.rows.map((r) => r.key).sort()).toEqual(['AUTH-1', 'AUTH-2']);
    expect(pills(over).length).toBe(2);
    const due = (await itemPage(t, `/w/${ws}/work/AUTH-1`, me.headers)).side.plan.find((r) => r.label === 'Due')?.value;
    expect(due).toMatchObject({ kind: 'text', bad: 'Overdue' });
    expect(due?.kind === 'text' ? due.text : '').toMatch(/^\d{4}-\d{2}-\d{2}, overdue$/);
  });

  test('newlyDue names the items that became overdue or due soon since a day, once', async () => {
    const { t, p, today } = await seeded();
    const notices = await newlyDue(t.ctx.db, p.orgId, addDays(today, -1), { today, soonDays: 3 });
    expect(notices.map((n) => [n.key, n.status])).toEqual([['AUTH-1', 'overdue'], ['AUTH-4', 'soon']]);
    expect(notices[0]!.workspaceId).toBeTruthy();
    expect(await newlyDue(t.ctx.db, p.orgId, today, { today, soonDays: 3 })).toEqual([]);
    // A week away, everything still open has become overdue or come into the window since then.
    expect((await newlyDue(t.ctx.db, p.orgId, addDays(today, -7), { today, soonDays: 3 })).map((n) => n.key)).toEqual(['AUTH-2', 'AUTH-1', 'AUTH-3', 'AUTH-5', 'AUTH-4']);
  });
});
