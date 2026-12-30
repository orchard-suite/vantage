/** One scale of agent time for agent work (VAN-3174): the size is the band of the estimate, and work over six hours is split. */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { world } from '../testing.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { sizeWeight } from '../forecast/flow.ts';
import { kindOf, roleWords } from './kinds.ts';
import { rebandSizes } from './relabel.ts';
import { bandOf, middleOf, sizeValue, SIZES } from './size-scale.ts';
import { findItem } from './access.ts';
import { move, put } from './write.ts';
import { claim, finish } from './work.ts';

const kind = (block: string) => kindOf(parseDocumentText(`title: Slices\nkind:\n${block}views: []\n`).document!)!;
const sizeOf = (def: ReturnType<typeof kind>) => def.labels.find((l) => l.name === 'size');

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item, labels: [{ name: size, type: choice, title: Size, choices: [small, medium, large] }] }\nviews: []\n';

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  return { p: ada.principal };
});

describe('the scale of agent time', () => {
  test('an estimate lands in the band that holds it, and past six hours it is refused with a word to split', () => {
    expect([1, 4.9, 5, 14, 15, 44, 45, 119, 120, 360].map(bandOf)).toEqual(['XS', 'XS', 'S', 'S', 'M', 'M', 'L', 'L', 'XL', 'XL']);
    expect(() => bandOf(361)).toThrow(/over 6 hours, so it is not a size: split the item/);
    expect(() => bandOf(0)).toThrow(/above 0/);
    // A size is given as the band, an old word, or the estimate in minutes.
    expect(['m', 'XL', 'small', 'large', 40, '40', '90m'].map(sizeValue)).toEqual(['M', 'XL', 'S', 'L', 'M', 'M', 'L']);
    expect(() => sizeValue('huge')).toThrow(/XS, under 5 minutes; S, 5 to 15 minutes; M, 15 to 45 minutes; L, 45 minutes to 2 hours; XL, 2 to 6 hours/);
  });

  test('every agent kind sizes on the scale whatever it names; people work and requests keep their own', () => {
    expect(sizeOf(kind('  prefix: AW\n  name: Agent work\n  base: agentic-work\n  labels: [{ name: size, type: choice, title: Size, choices: [small, medium, large] }]\n'))?.choices).toEqual([...SIZES]);
    expect(sizeOf(kind('  prefix: RD\n  name: Roadmap\n  base: roadmap-item\n'))?.choices).toEqual([...SIZES]);
    expect(sizeOf(kind('  prefix: PW\n  name: People work\n  base: people-work\n'))?.choices).toEqual(['small', 'medium', 'large']);
    expect(sizeOf(kind('  prefix: RQ\n  name: Requests\n  base: request\n'))?.choices).toEqual(['small', 'medium', 'large']);
    // So does a kind two steps from it, whatever steps the kind between changes.
    const between = kind('  name: Shop work\n  base: people-work\n  changes: { states: [{ id: review, text: Peer review }] }\n');
    const till = kindOf(parseDocumentText('title: Till work\nkind: { name: Till work, base: comet/shop-work }\n').document!, between)!;
    expect([sizeOf(till)?.choices, roleWords(till).owner]).toEqual([['small', 'medium', 'large'], 'Assignee']);
  });

  test('the forecast weighs a size on the scale by the middle of its band', () => {
    const labels = [{ name: 'size', type: 'choice', choices: [...SIZES] }];
    expect(SIZES.map((s) => sizeWeight(labels, s))).toEqual(SIZES.map((s) => middleOf(s)));
    expect(SIZES.map((s) => middleOf(s))).toEqual([2.5, 10, 30, 82.5, 240]);
    // A kind that names its own sizes keeps their place as its weight.
    expect(sizeWeight([{ name: 'size', type: 'choice', choices: ['small', 'medium', 'large'] }], 'large')).toBe(3);
  });
});

describe('a size comes from the estimate', () => {
  test('shaping with minutes sets the band, claiming with an estimate moves it, and work past six hours is refused', async () => {
    const t = await shop();
    const p = t.made.p;
    const key = (await put(t.ctx, p, { kind: 'SW', title: 'Patch the two price servers', labels: { size: 40 }, owner: 'me' }, 'p1')).key;
    expect((await findItem(t.ctx, p, key)).item.labels['size']).toBe('M');
    await expect(put(t.ctx, p, { item: key, labels: { size: 400 } }, 'p2')).rejects.toThrow(/split the item into parts/);

    await move(t.ctx, p, key, { to: 'doing' }, 'm1');
    const said = await claim(t.ctx, p, key, undefined, 'c1', undefined, 100);
    expect(said.line).toContain('sized L, 45 minutes to 2 hours, from your estimate');
    expect((await findItem(t.ctx, p, key)).item.labels['size']).toBe('L');
    // The same band again says nothing more.
    expect((await claim(t.ctx, p, key, undefined, 'c2', undefined, 50)).line).not.toContain('sized');

    const other = (await put(t.ctx, p, { kind: 'SW', title: 'Rotate the price key', labels: { size: 'S' }, owner: 'me' }, 'p3')).key;
    await move(t.ctx, p, other, { to: 'doing' }, 'm2');
    await expect(claim(t.ctx, p, other, undefined, 'c3', undefined, 480)).rejects.toThrow(/over 6 hours/);
  });

  test('an old size an item holds is read into the scale once, as the hub starts', async () => {
    const t = await shop();
    const p = t.made.p;
    const key = (await put(t.ctx, p, { kind: 'SW', title: 'Patch the two price servers', labels: { size: 'S' }, owner: 'me' }, 'p1')).key;
    // As an item filed before the scale holds it.
    await t.ctx.db.query(`update item_rows set labels = jsonb_set(labels, '{size}', '"large"') where key = $1`, [key]);
    expect(await rebandSizes(t.ctx.db, t.ctx.log)).toBe(1);
    expect((await findItem(t.ctx, p, key)).item.labels['size']).toBe('L');
    expect(await rebandSizes(t.ctx.db, t.ctx.log)).toBe(0);
  });

  test("a kind's sizes read counts each size's finished items against its band", async () => {
    const t = await shop();
    const p = t.made.p;
    let n = 0;
    for (const [size, seconds] of [['S', 600], ['S', 240], ['S', 1200], ['M', 1800]] as const) {
      const key = (await put(t.ctx, p, { kind: 'SW', title: `A change of ${seconds} seconds`, labels: { size }, owner: 'me' }, `p${n++}`)).key;
      await move(t.ctx, p, key, { to: 'doing' }, `m${n++}`);
      await claim(t.ctx, p, key, undefined, `c${n++}`);
      await finish(t.ctx, p, key, { move: 'done', run: { summary: 'Worked it.', proof: [], seconds } }, `f${n++}`);
    }
    const sizes = await outline(t.ctx, p, parseAddress('SW#sizes'));
    expect(sizes).toContain('Sizes are bands of agent time (VAN-3174): XS, under 5 minutes; S, 5 to 15 minutes');
    expect(sizes).toContain('S, 5 to 15 minutes: 3 finished');
    expect(sizes).toContain('against its band: 1 within, 1 took less, 1 took more');
    expect(sizes).toContain('M, 15 to 45 minutes: 1 finished');
  });
});
