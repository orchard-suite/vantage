/** Whoever changes the ground says what it shakes (VAN-0007, VAN-3111): marks on a write, the holds verb, and the reads that find the work. */
import { afterEach, describe, expect, test } from 'bun:test';
import { RECORD } from '../decisions/test-kit.ts';
import { supersedeDecision, updateDecision } from '../decisions/write.ts';
import { runAction } from '../mcp/item-tools.ts';
import { parseAddress } from '../text/address.ts';
import { patch, write } from '../text/change.ts';
import { itemPart } from '../text/items.ts';
import { readThing } from '../text/things.ts';
import type { TestApp } from '../testing.ts';
import { approved as kit, refusal, SPINE } from './footing-kit.ts';
import { holds } from './recheck.ts';
import { put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const approved = () => kit(opened);
const NEW_RULE = { decision: 'Orders go through a queue now.', message: 'orders queue first' };

describe('a record change that shakes approved work', () => {
  test('is refused until the writer marks each item, naming them and the read for all; a minor fix asks nothing', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Only the Shop API writes orders, always.', minor: true });
    const no = await refusal(updateDecision(s.t.ctx, s.p, s.one.ref, NEW_RULE));
    expect(no.status).toBe(400);
    expect(no.message).toContain(`${s.one.ref} moves what 1 approved item rests on: AUTH-2 Cache the prices`);
    expect(no.message).toContain('/work/AUTH-2');
    expect(no.message).toContain('touches: { AUTH-2: holds }');
    expect(no.message).toContain(`?rests-on: ${s.one.ref} state: open`);
    expect((await s.item()).footing).not.toBeNull();
    const stray = await refusal(updateDecision(s.t.ctx, s.p, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-2': 'holds', 'AUTH-1': 'holds' } }));
    expect(stray.message).toContain(`touches names AUTH-1, which ${s.one.ref} leaves standing`);
  });

  test('holds lands the change and judges only what it moved, so the item stays offered', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-2': 'holds' } });
    expect(await s.stale()).toEqual([]);
    expect(await itemPart(s.t.ctx, s.p, 'AUTH-2', 'history')).toContain(`${s.one.ref} changed: orders queue first; it still holds`);
  });

  test('reshape sends the item back to be shaped, with a note that names the change', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-2': 'reshape' } });
    expect((await s.item()).state).toBe('shaping');
    expect(await s.stale()).toEqual([]);
    expect(await itemPart(s.t.ctx, s.p, 'AUTH-2', 'history')).toContain(`${s.one.ref} changed: orders queue first; sent back to be shaped`);
  });

  test('a ruling marks nothing, and the work goes stale for its owner', async () => {
    const s = await approved();
    await s.ruled(s.one.ref, NEW_RULE);
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('the text form carries the marks in the record header, and the answer says what they did', async () => {
    const s = await approved();
    const edit = { address: s.one.ref, old: 'Only the Shop API writes orders.', new: 'Orders go through a queue now.' };
    const [no] = await patch(s.t.ctx, s.p, [edit], { surface: 'mcp', message: 'orders queue first' });
    expect(no!.status).toBe('refused');
    expect(no!.message).toContain('touches: { AUTH-2: holds }');
    const { text, version } = await readThing(s.t.ctx, s.p, parseAddress(s.one.ref));
    const marked = text.replace('Only the Shop API writes orders.', 'Orders go through a queue now.').replace(/^status: (.*)$/m, 'status: $1\ntouches: { AUTH-2: reshape }');
    const [ok] = await write(s.t.ctx, s.p, [{ address: s.one.ref, text: marked, base: version }], undefined, { surface: 'mcp', message: 'orders queue first' });
    expect(ok!.status).toBe('saved');
    expect(ok!.message).toContain('AUTH-2 goes back to be shaped');
    expect((await s.item()).state).toBe('shaping');
  });

  test('accepting a record on a seam asks about the work beside it', async () => {
    const s = await approved();
    const third = await s.create({ title: 'Refunds go through the Shop API', status: 'proposed' });
    const page = `# The spine\n\n- **Orders** sit on [[decision:${s.one.ref}]] and [[decision:${third.ref}]].\n`;
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ name: 'spine', yaml: SPINE, pages: { 'pages/spine.md': page } }) })).status).toBe(201);
    const rail = await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${third.ref}`, { headers: s.me.headers })).text();
    expect(rail).toContain('Approved work this moves');
    expect(rail).toContain('/work/AUTH-2');
    const no = await refusal(updateDecision(s.t.ctx, s.p, third.ref, { status: 'accepted', changes: 'none' }));
    expect(no.message).toContain(`${third.ref} moves what 1 approved item rests on: AUTH-2`);
    await updateDecision(s.t.ctx, s.p, third.ref, { status: 'accepted', changes: 'none', touches: { 'AUTH-2': 'holds' } });
    expect(await s.stale()).toEqual([]);
    expect(await itemPart(s.t.ctx, s.p, 'AUTH-2', 'history')).toContain(`${third.ref} was accepted; it still holds`);
    expect(await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${third.ref}`, { headers: s.me.headers })).text()).not.toContain('Approved work this moves');
  });

  test('an accepted successor shakes the work on the record it replaces', async () => {
    const s = await approved();
    const next = { ...RECORD, title: 'Orders go through a queue', status: 'accepted' as const };
    const no = await refusal(supersedeDecision(s.t.ctx, s.p, s.two.ref, next));
    expect(no.message).toContain(`superseding ${s.two.ref} moves what 1 approved item rests on: AUTH-2`);
    await supersedeDecision(s.t.ctx, s.p, s.two.ref, { ...next, touches: { 'AUTH-2': 'holds' } });
    expect(await s.stale()).toEqual([]);
  });
});

describe("an item's new text", () => {
  test('asks about the parts approved under it, through a put and through its text', async () => {
    const s = await approved();
    const no = await refusal(put(s.t.ctx, s.p, { item: 'AUTH-1', body: 'Done when a price shows at once.' }, 'b1'));
    expect(no.message).toContain("AUTH-1's new text moves what 1 approved item rests on: AUTH-2");
    await put(s.t.ctx, s.p, { item: 'AUTH-1', title: 'Prices load faster' }, 'b2');
    expect(await s.stale()).toEqual([]);
    await put(s.t.ctx, s.p, { item: 'AUTH-1', body: 'Done when a price shows at once.', touches: { 'AUTH-2': 'holds' } }, 'b3');
    expect(await s.stale()).toEqual([]);
    expect(await itemPart(s.t.ctx, s.p, 'AUTH-2', 'history')).toContain("AUTH-1's text changed; it still holds");

    const { text, version } = await readThing(s.t.ctx, s.p, parseAddress('AUTH-1'));
    const marked = text.replace('Done when a price shows at once.', 'Done when a price shows before the page.').replace(/^title: (.*)$/m, 'title: $1\ntouches: { AUTH-2: reshape }');
    const [ok] = await write(s.t.ctx, s.p, [{ address: 'AUTH-1', text: marked, base: version }], undefined, { surface: 'mcp' });
    expect(ok!.status).toBe('saved');
    expect((await s.item()).state).toBe('shaping');
  });
});

describe('the holds verb', () => {
  test('says a stale item still holds, and is refused where nothing moved or nothing was approved', async () => {
    const s = await approved();
    expect((await refusal(holds(s.t.ctx, s.p, 'AUTH-2', {}, 'h0'))).message).toContain('AUTH-2 is not stale');
    expect((await refusal(holds(s.t.ctx, s.p, 'AUTH-1', {}, 'h1'))).message).toContain('AUTH-1 was never approved');
    await s.ruled(s.one.ref, NEW_RULE);
    const ok = await runAction(s.t.ctx, s.p, { item: 'AUTH-2', holds: { note: 'The queue is behind the same API.' } });
    expect(ok.line).toContain(`AUTH-2 still holds: judged ${s.one.ref}; vantage_queue offers it again`);
    expect(await s.stale()).toEqual([]);

    await s.ruled(s.two.ref, { decision: 'Prices are cached for an hour.' });
    const r = await s.t.json(`/api/v1/items/AUTH-2/holds`, { method: 'POST', headers: { ...s.me.headers, 'idempotency-key': 'h2' }, body: JSON.stringify({ note: 'An hour is fine.' }) });
    expect(r.status).toBe(200);
    expect(await s.stale()).toEqual([]);
  });
});

describe('the rests-on read', () => {
  test('lists the open work that rests on a record or an item', async () => {
    const s = await approved();
    const keys = async (q: string) => (await readThing(s.t.ctx, s.p, parseAddress(`?${q}`))).text;
    expect(await keys(`rests-on: ${s.one.ref} state: open`)).toContain('AUTH-2');
    expect(await keys('rests-on: AUTH-1')).toContain('AUTH-2');
    expect(await keys(`rests-on: ${s.one.ref}`)).not.toContain('AUTH-1 ');
  });
});
