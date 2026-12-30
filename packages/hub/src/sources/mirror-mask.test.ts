import { describe, expect, test } from 'bun:test';
import { MASK, maskTickets } from '@vantage/connectors';
import { checkPush } from '../render/push-task.ts';
import { MASK_RULES } from './mirror-mask.ts';
import { SHA, seeded, ticket } from './mirror-kit.ts';

// A made-up value in a token's shape; never a live credential.
const TOKEN = `ATATT3xFfGF0${'Zq9Lm2Np4Rs6Tu8Vw'.repeat(2)}`;

describe('a mirror masks secrets and says when an attachment did not arrive (VANW-909)', () => {
  test('a push is masked before it is stored, and the run says how many values went', () => {
    const out = checkPush({ text: JSON.stringify({ entities: [], relations: [], tickets: [ticket('SHOP-1', { body: `token: ${TOKEN}` })] }), slug: 'jira', receivedAt: '2026-01-01T00:00:00.000Z', who: 'x' });
    if (!out.ok) throw new Error(out.error);
    expect(out.stored).not.toContain(TOKEN);
    expect(out.stored).toContain(MASK);
    expect(out.warnings.join('\n')).toContain('masked 1 values shaped like a secret');
  });

  test('a masked ticket flags its item once, and the card says so', async () => {
    const s = await seeded();
    const { tickets } = maskTickets([ticket('SHOP-1', { body: `token: ${TOKEN}`, comments: [{ id: 'c1', at: '2026-01-03T00:00:00.000Z', text: `password: ${TOKEN}` }] })]);
    await s.push(tickets);
    await s.push(tickets.map((t) => ({ ...t, title: 'Renamed' })));
    const flags = await s.t.ctx.db.query<{ count: number }>("select (data ->> 'count')::int as count from item_events where type = 'masked'");
    expect(flags).toEqual([{ count: 2 }]);
    const read = await s.t.ctx.db.query<{ text: string }>('select text from item_bodies');
    expect(read.every((b) => !b.text.includes(TOKEN))).toBe(true);
  });

  test('a run masks what earlier runs copied, in titles, bodies, notes, and history, and flags each item', async () => {
    const s = await seeded();
    // Copied before the guard: the raw text lands as it was.
    await s.push([ticket('SHOP-1', { title: `Rotate ${TOKEN}`, body: `token: ${TOKEN}`, comments: [{ id: 'c1', at: '2026-01-03T00:00:00.000Z', text: `the key is ${TOKEN}` }], history: [{ id: 'h1', at: '2026-01-03T00:00:00.000Z', changes: [{ field: 'Labels', to: TOKEN }] }] })]);
    await s.t.ctx.db.query('update workspace_mirrors set masked_rules = 0');
    await s.push([ticket('SHOP-2')]);
    const left = await s.t.ctx.db.query<{ n: number }>("select ((select count(*) from item_events where data::text like $1) + (select count(*) from item_bodies where text like $1) + (select count(*) from item_rows where title like $1))::int as n", [`%${TOKEN}%`]);
    expect(left).toEqual([{ n: 0 }]);
    const flagged = await s.t.ctx.db.query<{ key: string; count: number }>("select i.key, (e.data ->> 'count')::int as count from item_events e join items i on i.id = e.item_id where e.type = 'masked'");
    expect(flagged).toEqual([{ key: 'SHOP-1', count: 5 }]);
    const row = (await s.t.ctx.db.query<{ title: string }>("select title from items where key = 'SHOP-1'"))[0]!;
    expect(row.title).toBe(`Rotate ${MASK}`);
    expect((await s.t.ctx.db.query<{ masked_rules: number }>('select masked_rules from workspace_mirrors'))[0]!.masked_rules).toBe(MASK_RULES);
  });

  test("an attachment not yet carried is named in the item's body until it arrives", async () => {
    const s = await seeded();
    const shot = { id: 'att1', name: 'shot.png', url: 'https://example.atlassian.net/att1', contentType: 'image/png' };
    await s.push([ticket('SHOP-1', { body: '', attachments: [shot] })]);
    const body = async () => (await s.t.ctx.db.query<{ text: string }>("select b.text from item_bodies b join items i on i.body_id = b.id where i.key = 'SHOP-1'"))[0]!.text;
    expect(await body()).toContain('## Attachments not here yet\n\n- shot.png: on [the ticket](https://example.atlassian.net/browse/SHOP-1), not yet carried to the hub');
    await s.push([ticket('SHOP-1', { body: '', attachments: [{ ...shot, sha256: SHA }] })]);
    expect(await body()).not.toContain('Attachments not here yet');
  });
});
