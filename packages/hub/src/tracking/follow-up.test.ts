/** Follow-ups (VAN-3116): a person's promises as items in their own space, read late by their due date, kept one kind to a space, and not work. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { forecastsWork } from '../forecast/read.ts';
import { addDays } from './due.ts';
import { dayOf } from '../day.ts';
import { shippedDef } from './kinds.ts';
import { find } from './read.ts';
import { move, put } from './write.ts';
import { workspaceAt } from '../text/workspace-at.ts';

const KIND = 'title: My follow-ups\nkind: { prefix: FUP, name: Follow-ups, base: follow-up }\nviews: []\n';

describe('the follow-up kind', () => {
  test('is open, done, or dropped, says which way it runs, and is not work', () => {
    const def = shippedDef('follow-up');
    expect(def.states.map((s) => `${s.id}:${s.class}`)).toEqual(['open:not-started', 'done:done', 'dropped:parked']);
    expect(def.labels.map((l) => `${l.name}:${l.type}`)).toEqual(['way:choice', 'who:text', 'due:date', 'from:text', 'start:date']);
    expect(def.labels.find((l) => l.name === 'way')?.choices).toEqual(['owe', 'waiting']);
    expect(forecastsWork({ base: 'follow-up' })).toBe(false);
  });

  test('a late one reads overdue until it is done, and a space keeps one kind', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const home = await workspaceAt(t.ctx, p, '~', 'author');
    const post = (yaml: string) => t.json(`/api/v1/workspaces/${home.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) });
    expect((await post(KIND)).status).toBe(201);
    const today = dayOf();
    await put(t.ctx, p, { kind: 'FUP', title: 'Send the budget split', labels: { way: 'owe', who: 'bob', due: addDays(today, -2), from: 'journal 2026-12-02' } }, 'f1');
    await put(t.ctx, p, { kind: 'FUP', title: 'The vendor quote', labels: { way: 'waiting', who: 'cy', due: addDays(today, 30) } }, 'f2');
    const late = async () => (await find(t.ctx, p, { kinds: ['FUP'], due: 'overdue' })).rows.map((r) => r.key);
    expect(await late()).toEqual(['FUP-1']);
    // Done needs nothing, and a done one is never late.
    await move(t.ctx, p, 'FUP-1', { to: 'done' }, 'm1');
    expect(await late()).toEqual([]);
    // A second follow-ups kind in the same space is refused.
    const second = await post(KIND.replace('prefix: FUP', 'prefix: FUP2').replace('My follow-ups', 'More follow-ups'));
    expect(second.status).toBe(400);
    expect(JSON.stringify(second.body)).toContain('already has a follow-up kind');
    await t.ctx.db.close();
  });
});
