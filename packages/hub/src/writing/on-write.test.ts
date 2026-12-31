/** An item write hears what reads hard by the organization's rules, which a Platform admin sets, and the guide follows them (VAN-3150). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { put } from '../tracking/write.ts';
import { read } from '../text/read.ts';
import type { ModelProvider } from '../revise/provider.ts';
import { writeTitleJudge } from './title-judge.ts';
import { waitsOnDays } from '../tracking/prove-now.ts';
import { aboutOf } from '../sprout/about.ts';
import { carryOnWords } from '../sprout/carry-on.ts';
import { findItem } from '../tracking/access.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const HARD = 'Under SHOP-2001, per the plan.\n\n## Done when\n\n- The `prices` route answers from the cache, which `api/prices.ts` reads through `cache.get`, under load.\n';
const PLAIN = 'Shoppers see prices at once.\n\n## Done when\n\n- Prices show in under a second.\n  - The `prices` load test passes.\n';

async function world() {
  const t = await bare();
  const me = await t.bearer('author');
  const admin = await t.bearer('admin-1', { admin: true });
  const other = await t.bearer('writer-2', { admin: false });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { t, p: me.principal, other: other.headers, admin: admin.headers };
}

describe('the writing rules on a write (VAN-3150)', () => {
  test('a hard item is kept and its answer says what to fix; a plain one and a mirrored one hear nothing', async () => {
    const { t, p } = await world();
    const hard = await put(t.ctx, p, { kind: 'SW', title: 'Prices answer from the cache', body: HARD }, 'k1');
    expect(hard.status).toBe('done');
    expect(hard.line).toContain('reads hard for a person (guide#writing-an-item): 1) Done when line 1 holds code');
    expect(hard.line).toContain('SHOP-2001 is named by key alone');
    const plain = await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once', body: PLAIN }, 'k2');
    expect(plain.line).not.toContain('reads hard');
    const edited = await put(t.ctx, p, { item: plain.key, edits: [{ old: 'Shoppers see prices at once.', new: 'Under SHOP-2001, prices change.' }] }, 'k3');
    expect(edited.line).toContain('SHOP-2001 is named by key alone');
  });

  test("an agent's title with a fault, on a hub with no judge to mend it, is refused with its fix; a person's is never judged (VAN-3150)", async () => {
    const { t, p } = await world();
    const agent = { ...p, surface: 'mcp' as const };
    const bad = 'A rule on the work type that the hub runs with no model';
    await expect(put(t.ctx, agent, { kind: 'SW', title: bad }, 'a1')).rejects.toThrow(/would stop a person new to the program: 1\) "the hub" is the hub's word; say "Vantage"; 2\) "no model" is the hub's word; say "no AI"/);
    await expect(put(t.ctx, agent, { kind: 'SW', title: 'Investigate SHOP-12 cache misses' }, 'a2')).rejects.toThrow(/names SHOP-12 by key.*opens with "Investigate"/);
    await expect(put(t.ctx, agent, { kind: 'SW', title: 'feat(api): `prices.ts` reads the cache' }, 'a3')).rejects.toThrow(/holds code.*opens with a tag/);
    const plain = await put(t.ctx, agent, { kind: 'SW', title: 'Checkout shows a total of $0 after a coupon is removed' }, 'a4');
    expect(plain.status).toBe('done');
    await expect(put(t.ctx, agent, { item: plain.key, title: bad }, 'a5')).rejects.toThrow(/would stop a person new/);
    const person = await put(t.ctx, p, { kind: 'SW', title: bad }, 'a6');
    expect(person.status).toBe('done');
    expect(person.line).not.toContain('would stop');
  });

  test("the hub rewords an agent's title the judge reads as unclear or that runs too long, and keeps the write; one it cannot mend is kept with what stumbles, or refused with its closest try when it is too long; a person's, and a judge that is down, hold nothing (VAN-3150)", async () => {
    const { t, p } = await world();
    const agent = { ...p, surface: 'mcp' as const };
    const MENDED = 'Shoppers see prices load at once';
    let judged = 0;
    let pass: boolean | undefined = false;
    let unclear = ['cache path'];
    let rewrite: string | undefined = MENDED;
    let prompt = '';
    const ai: ModelProvider = {
      defaultModel: 'claude-haiku-5-5',
      models: async () => ['claude-haiku-5-5'],
      ask: async (r) => {
        if (pass === undefined) throw new Error('the model API did not answer');
        const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
        // The writer is asked for titles; the judge for verdicts, and it passes the writer's.
        if ('titles' in (r.tool!.schema['properties'] as object)) return { input: { titles: rewrite ? [{ n: 1, title: rewrite }] : [] }, usage };
        judged++;
        prompt = r.prompt;
        const ok = pass || r.prompt.includes(MENDED);
        return { input: { verdicts: [{ n: 1, means: ok ? 'Shoppers see prices at once' : 'Something about how prices move through a cache', unclear: ok ? [] : unclear, once: true, same: true }] }, usage };
      },
    };
    const ctx = { ...t.ctx, ai };
    // The judge is off: nothing is judged.
    expect((await put(ctx, agent, { kind: 'SW', title: 'Prices ride the cache path' }, 'j0')).status).toBe('done');
    expect(judged).toBe(0);
    await writeTitleJudge(ctx, p, { on: true }, 'api');
    const mended = await put(ctx, agent, { kind: 'SW', title: 'Prices ride the cache path' }, 'j1');
    expect(mended.line).toContain(`Its title is "${MENDED}": the hub reworded "Prices ride the cache path" (a person new to the program reads this title as "Something about how prices move through a cache", and would not know "cache path")`);
    expect((await read(ctx, p, [mended.key])).text).toContain(`title: ${MENDED}`);
    // A title is read by the line for what it is: a work item's as a change, never a record's.
    expect(prompt).toContain('is="a change or a fault"');
    const long = await put(ctx, agent, { kind: 'SW', title: 'Shoppers see the price of every item in the cart at once when they open the checkout page on a phone or a laptop' }, 'j1b');
    expect(long.line).toContain(`Its title is "${MENDED}"`);
    // A title only the judge fails, or one only long, is kept when the writer cannot mend it, and the answer says what to mend; one with a sure fault is refused with the writer's closest try.
    rewrite = undefined;
    expect((await put(ctx, agent, { kind: 'SW', title: 'Prices ride the cache path' }, 'j1c')).line).toContain('Its title is kept as you wrote it, and reads hard: a person new to the program reads this title as "Something about how prices move through a cache", and would not know "cache path"');
    rewrite = 'Prices move on a cache path';
    expect((await put(ctx, agent, { kind: 'SW', title: 'Shoppers see prices '.repeat(6) }, 'j1d0')).line).toContain('Its title is kept as you wrote it, and reads hard: it is 119 characters; a title is at most 100');
    await expect(put(ctx, agent, { kind: 'SW', title: 'Investigate SHOP-12' }, 'j1d')).rejects.toThrow(/it names SHOP-12 by key.*The hub's closest try: "Prices move on a cache path"/);
    // A person's long title is saved, with a word that it runs long.
    expect((await put(ctx, p, { kind: 'SW', title: 'Shoppers see prices '.repeat(6).trim() }, 'j1e')).line).toContain('the title is 119 characters; keep it to 80');
    const before = judged;
    expect((await put(ctx, p, { kind: 'SW', title: 'Prices ride the cache path' }, 'j2')).status).toBe('done');
    expect(judged).toBe(before);
    // A fail that quotes none of the title's own words, or only a name every reader knows, is a pass.
    unclear = ['which prices? no example given', 'Sprout (the hub\'s own assistant)', { words: 'at once', stops: false }] as never;
    expect((await put(ctx, agent, { kind: 'SW', title: 'Sprout shows prices at once' }, 'j2b')).status).toBe('done');
    // A title the judge passes goes in; a judge that is down holds no write.
    pass = true;
    expect((await put(ctx, agent, { kind: 'SW', title: 'Shoppers see prices at once' }, 'j3')).status).toBe('done');
    pass = undefined;
    expect((await put(ctx, agent, { kind: 'SW', title: 'Shoppers see the cart total at once' }, 'j4')).status).toBe('done');
  });

  test("a line of Done when its builder cannot prove now is refused: one that plainly waits for days whoever writes it, and an agent's the model reads so, with a line that proves the same; what the product itself waits passes (VAN-3131)", async () => {
    const { t, p } = await world();
    const agent = { ...p, surface: 'mcp' as const };
    const body = (line: string, under = ''): string => `Prices show at once.\n\n## Done when\n\n- ${line}\n${under}`;
    const waits = ['Refusals stay near zero for a week of normal filing.', '(live) The reports show a week of real use.', 'Refused writes fall below 10 in 100 over a week on the busy hub.', 'It has run for three nights in a row.', "A week after release, the log's size is measured.", 'Nothing reads the old table for 30 days, and then it is dropped.'];
    for (const w of waits) expect([w, waitsOnDays(w)]).toEqual([w, true]);
    const fine = ['A page unread for 30 days is archived.', 'The last 30 days of logs name no reader of the old table.', 'The runs tab draws lanes per run over a day or a week.', 'A measure with no source for a day shows as missing, never zero.', 'Each person shows asks opened and the median time to answer over 7 days.', 'A price change shows within a minute.', 'The Done column is in-progress work over a sprint.'];
    for (const f of fine) expect([f, waitsOnDays(f)]).toEqual([f, false]);
    await expect(put(t.ctx, p, { kind: 'SW', title: 'Prices show at once', body: body(waits[0]!) }, 'w1')).rejects.toThrow(/never by waiting for days to pass.*do it .*replay it .*repeat it .*look back/);
    await expect(put(t.ctx, p, { kind: 'SW', title: 'Prices show at once', body: body('No index is unused.', '  - The count of each, over a week after release.\n') }, 'w2')).rejects.toThrow('"No index is unused." is refused');
    // A line an item already holds never stops a write to the rest of it.
    const kept = await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once', body: body(waits[0]!), copied: true }, 'w3');
    expect((await put(t.ctx, p, { item: kept.key, edits: [{ old: 'Prices show at once.', new: 'Shoppers see prices at once.' }] }, 'w4')).status).toBe('done');
    const read: string[] = [];
    const ai: ModelProvider = {
      defaultModel: 'claude-haiku-5-5',
      models: async () => ['claude-haiku-5-5'],
      ask: async (r) => {
        const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
        if (!('checks' in (r.tool!.schema['properties'] as object))) return { input: { verdicts: [{ n: 1, means: 'Prices show', pass: true, unclear: [] }] }, usage };
        read.push(r.prompt);
        return { input: { checks: [{ n: 1, now: !r.prompt.includes('Dealers have used'), why: 'waits for dealers to come', instead: 'A scripted dealer checks out.' }] }, usage };
      },
    };
    const ctx = { ...t.ctx, ai };
    await writeTitleJudge(ctx, p, { on: true }, 'api');
    const people = 'Dealers have used the new checkout with no complaint.';
    await expect(put(ctx, agent, { kind: 'SW', title: 'Prices show at once', body: body(people) }, 'w5')).rejects.toThrow('waits for dealers to come. One that proves the same: "A scripted dealer checks out."');
    expect((await put(ctx, agent, { kind: 'SW', title: 'Prices show at once', body: body('A price change shows within a minute.') }, 'w6')).status).toBe('done');
    // A person's line is never refused on a model's word: its builder hears of it as it starts, and rewords it first.
    const before = read.length;
    const person = await put(ctx, p, { kind: 'SW', title: 'Prices show at once', body: body(people) }, 'w7');
    expect(read.length).toBe(before);
    const opened = await aboutOf(ctx, p, { item: person.key!, start: true });
    expect(opened.text).toContain(`## Reword these lines first`);
    expect(opened.text).toContain(`- "${people}" (waits for dealers to come). Such as: "A scripted dealer checks out."`);
    // So does one the hub starts again, whose item was handed out before anybody read its lines.
    expect(await carryOnWords(ctx, (await findItem(ctx, p, person.key!)).item)).toContain(`- "${people}" (waits for dealers to come).`);
  });

  test('a Platform admin sets the rules and goes back to the defaults; nobody else may', async () => {
    const { t, p, other, admin } = await world();
    const before = await t.json('/api/v1/admin/writing', { headers: admin });
    expect(before.body['custom']).toBe(false);
    const writing = { ...(before.body['writing'] as Record<string, unknown>), limits: { title: 30, opening: 160, line: 25 }, sections: { why: 'Why', out: 'Not in this', agent: 'Details' } };
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: other, body: JSON.stringify(writing) })).status).toBe(403);
    const saved = await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify(writing) });
    expect(saved.body['status']).toBe('saved');
    expect((await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once for every shopper' }, 'k4')).line).toContain('the title is 37 characters; keep it to 30');
    const guide = await read(t.ctx, p, ['guide#writing-an-item']);
    expect(guide.text).toContain('- A title is at most 30 characters,');
    expect(guide.text).toContain('## Details');
    const off = await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ ...writing, warn: false }) });
    expect(off.body['status']).toBe('saved');
    expect((await put(t.ctx, p, { kind: 'SW', title: 'Prices show at once for every shopper', body: HARD }, 'k5')).line).not.toContain('reads hard');
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ ...writing, sections: { why: 'Done when', out: 'Out', agent: 'Details' } }) })).status).toBe(400);
    expect((await t.json('/api/v1/admin/writing', { method: 'PUT', headers: admin, body: JSON.stringify({ reset: true }) })).body['status']).toBe('saved');
    expect((await read(t.ctx, p, ['guide#writing-an-item'])).text).toContain('- A title is at most 80 characters,');
  });
});
