/** Whoever changes the ground says what it shakes (VAN-0007, VAN-3111): marks on a write, the holds verb, and the reads that find the work. */
import { describe, expect, test } from 'bun:test';
import { RECORD } from '../decisions/test-kit.ts';
import { ruleDecision } from '../decisions/rule.ts';
import { supersedeDecision, updateDecision } from '../decisions/write.ts';
import { runAction } from '../mcp/item-tools.ts';
import { parseAddress } from '../text/address.ts';
import { patch, write } from '../text/change.ts';
import { readThing } from '../text/things.ts';
import { approved, refusal, SPINE } from './footing-kit.ts';
import { heldBy } from './held.ts';
import { holds } from './recheck.ts';
import { workOfRevision } from './ruling-work.ts';
import { link, put } from './write.ts';

const NEW_RULE = { decision: 'Orders go through a queue now.', message: 'orders queue first' };

describe('a record change that shakes approved work', () => {
  test('lands, and tells its writer each item it left unmarked and each mark that did nothing; a minor fix asks nothing', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Only the Shop API writes orders, always.', minor: true });
    expect(await s.stale()).toEqual([]);
    const told: string[] = [];
    await updateDecision(s.t.ctx, s.p, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-9': 'holds' } }, 'author', { tell: (l) => told.push(l) });
    expect(told[0]).toContain('the mark on AUTH-9 did nothing');
    // Approved work is out of date until it is judged; planned work on the record is named beside it (VAN-0025).
    expect(told[1]).toContain('[AUTH-2 (Cache the prices)]');
    expect(told[1]).toContain('"item": "AUTH-2", "holds"');
    expect(told[2]).toContain('[AUTH-1 (');
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('holds lands the change and keeps the item offered; reshape sends it back to be shaped; a ruling marks nothing and leaves it stale', async () => {
    const held = await approved();
    await updateDecision(held.t.ctx, held.p, held.one.ref, { ...NEW_RULE, touches: { 'AUTH-1': 'holds', 'AUTH-2': 'holds' } });
    expect([await held.stale(), (await held.item()).state]).toEqual([[], 'ready']);
    const reshaped = await approved();
    await updateDecision(reshaped.t.ctx, reshaped.p, reshaped.one.ref, { ...NEW_RULE, touches: { 'AUTH-1': 'holds', 'AUTH-2': 'reshape' } });
    expect([await reshaped.stale(), (await reshaped.item()).state]).toEqual([[], 'shaping']);
    const ruled = await approved();
    await ruled.ruled(ruled.one.ref, NEW_RULE);
    expect(await ruled.stale()).toEqual(['AUTH-2']);
  });

  test('a revision refuses a mark on work that does not rest on the record, its card says what Accept does to each item, and accepting it does that even when a mark went stale', async () => {
    const s = await approved();
    // An agent's change with no words of its person behind it waits as a revision (VAN-3087).
    const agent = { ...s.p, surface: 'mcp' as const, agent: { id: 'builder', label: 'a builder' } };
    const stray = await refusal(updateDecision(s.t.ctx, agent, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-2': 'holds', 'AUTH-9': 'holds' } }));
    expect([stray.status, stray.message.includes('touches names AUTH-9'), stray.message.includes('AUTH-1 Prices load fast')]).toEqual([400, true, true]);
    await put(s.t.ctx, s.p, { kind: 'TW', title: 'Show the old price', owner: 'me' }, 'p9');
    await link(s.t.ctx, s.p, 'AUTH-3', { rel: 'decision', target: s.one.ref }, 'l9');
    const waits = await updateDecision(s.t.ctx, agent, s.one.ref, { ...NEW_RULE, touches: { 'AUTH-2': 'holds', 'AUTH-3': 'holds' } });
    expect(waits.revision?.fields).toEqual(['decision']);
    expect((await heldBy(s.t.ctx, s.t.ctx.db, s.p.orgId, `record:${s.one.id}`)).map((i) => i.key)).toEqual(['AUTH-1']);
    const work = await workOfRevision(s.t.ctx, s.p, s.one, waits.revision?.touches);
    expect([work.items.map((i) => [i.key, i.fate]).sort(), work.hidden]).toEqual([[['AUTH-1', 'owner'], ['AUTH-2', 'stays'], ['AUTH-3', 'stays']], 0]);
    const back = await workOfRevision(s.t.ctx, s.p, s.one, { 'AUTH-3': 'holds' });
    expect(back.items.find((i) => i.key === 'AUTH-2')?.fate).toBe('owner');
    // The work moves on while the revision waits: a mark that names it still never refuses the ruling.
    await link(s.t.ctx, s.p, 'AUTH-3', { rel: 'decision', target: s.one.ref, remove: true }, 'l10');
    const done = await ruleDecision(s.t.ctx, s.p, s.one.ref, { accept: true });
    expect([done.revision, done.decision]).toEqual([null, NEW_RULE.decision]);
    expect([await s.stale(), (await s.item()).state]).toEqual([[], 'ready']);
  });

  test('the text form carries the marks in the record header, and the answer says what they did', async () => {
    const s = await approved();
    const [open] = await patch(s.t.ctx, s.p, [{ address: s.two.ref, op: 'set', path: 'decision', value: 'Prices are cached for five minutes.' }], { surface: 'mcp' });
    expect([open!.status, open!.message.split('\n').length]).toEqual(['saved', 2]);
    expect(await s.stale()).toEqual(['AUTH-2']);
    await holds(s.t.ctx, s.p, 'AUTH-2', {}, 't1');
    const { text, version } = await readThing(s.t.ctx, s.p, parseAddress(s.one.ref));
    const marked = text.replace('Only the Shop API writes orders.', 'Orders go through a queue now.').replace(/^status: (.*)$/m, 'status: $1\ntouches: { AUTH-1: holds, AUTH-2: reshape }');
    const [ok] = await write(s.t.ctx, s.p, [{ address: s.one.ref, text: marked, base: version }], undefined, { surface: 'mcp', message: 'orders queue first' });
    expect(ok!.status).toBe('saved');
    expect((await s.item()).state).toBe('shaping');
  });

  test('accepting a record on a seam asks about the work beside it', async () => {
    const s = await approved();
    const third = await s.create({ title: 'Refunds go through the Shop API', status: 'proposed' });
    const page = `# The spine\n\n- **Orders** sit on [[decision:${s.one.ref}]] and [[decision:${third.ref}]].\n`;
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ name: 'spine', yaml: SPINE, pages: { 'pages/spine.md': page } }) })).status).toBe(201);
    const told: string[] = [];
    await updateDecision(s.t.ctx, s.p, third.ref, { status: 'accepted', changes: 'none' }, 'author', { tell: (l) => told.push(l) });
    expect(told.join()).toContain('AUTH-2');
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('an accepted successor shakes the work on the record it replaces', async () => {
    const s = await approved();
    const next = { ...RECORD, title: 'Orders go through a queue', status: 'accepted' as const, reverses: RECORD.decision };
    const told: string[] = [];
    await supersedeDecision(s.t.ctx, s.p, s.two.ref, next, (l) => told.push(l));
    expect(told.join()).toContain('AUTH-2');
    expect(await s.stale()).toEqual(['AUTH-2']);
  });
});

describe("an item's new text", () => {
  test('asks about the parts approved under it, through a put and through its text', async () => {
    const s = await approved();
    expect((await put(s.t.ctx, s.p, { item: 'AUTH-1', body: 'Done when a price shows fast.' }, 'b1')).line).toContain('"item": "AUTH-2", "holds"');
    expect(await s.stale()).toEqual(['AUTH-2']);
    await holds(s.t.ctx, s.p, 'AUTH-2', {}, 'b1h');
    await put(s.t.ctx, s.p, { item: 'AUTH-1', title: 'Prices load faster' }, 'b2');
    expect(await s.stale()).toEqual([]);
    await put(s.t.ctx, s.p, { item: 'AUTH-1', body: 'Done when a price shows at once.', touches: { 'AUTH-2': 'holds' } }, 'b3');
    expect(await s.stale()).toEqual([]);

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
    expect((await refusal(holds(s.t.ctx, s.p, 'AUTH-2', {}, 'h0'))).status).toBe(409);
    expect((await refusal(holds(s.t.ctx, s.p, 'AUTH-1', {}, 'h1'))).status).toBe(409);
    await s.ruled(s.one.ref, NEW_RULE);
    await runAction(s.t.ctx, s.p, { item: 'AUTH-2', holds: { note: 'The queue is behind the same API.' } });
    expect(await s.stale()).toEqual([]);

    await s.ruled(s.two.ref, { decision: 'Prices are cached for an hour.' });
    const r = await s.t.json(`/api/v1/items/AUTH-2/holds`, { method: 'POST', headers: { ...s.me.headers, 'idempotency-key': 'h2' }, body: JSON.stringify({ note: 'An hour is fine.' }) });
    expect(r.status).toBe(200);
    expect(await s.stale()).toEqual([]);
  });
});

describe('the rests-on read', () => {
  test('lists the open work that rests on a record or an item, planned work too, as the refusal that points to it counts it', async () => {
    const s = await approved();
    const keys = async (q: string) => (await readThing(s.t.ctx, s.p, parseAddress(`?${q}`))).text;
    expect(await keys(`rests-on: ${s.one.ref} state: open`)).toContain('AUTH-2');
    expect(await keys('rests-on: AUTH-1')).toContain('AUTH-2');
    // AUTH-1 is not approved, and links the record as its decision: the refusal of a change to it names AUTH-1, so its read does.
    expect(await keys(`rests-on: ${s.one.ref} state: open`)).toContain('AUTH-1');
    expect(await keys(`rests-on: ${s.two.ref} state: open`)).not.toContain('AUTH-1');
  });
});
