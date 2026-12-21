/** Conflicts between records (VAN-3072): the write-time seam check, filing with a pick, the sweep's hand-out in decided order, settling in one act by people only, and never raising a pair ruled not a conflict again. */
import { beforeEach, describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { seamBlocks } from './seams.ts';
import { paged } from './sweep.ts';
import { fileRecordConflict } from './records.ts';
import { conflictsWaitingOn } from './waiting.ts';
import type { Decision } from '../decisions/types.ts';
import { ASK } from '../decisions/test-kit.ts';

const BASE = { category: 3, deciders: ['maintainers@example.com'], decidedOn: '2026-11-01', context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

const SPINE_YAML = 'title: Spine\nviews:\n  - { id: spine, kind: doc, title: The Spine, file: pages/spine.md }\n';
const spinePage = (): string => `# The spine

## Building blocks

- **Events leave the hub.** Changes go out as events.
  [[decision:ARC-3001]], [[decision:ARC-3002]]
- **Labels.** What a label means. [[decision:ARC-3003]] [[decision:ARC-3004]]

## Seams

| Seam | Default | Record |
|---|---|---|
| Notices | Dispatch | [[decision:ARC-3002]] |

## Questions

- Nothing here is a seam, though it cites [[decision:ARC-3001]] and [[decision:ARC-3004]].
`;

function conflictText(records: [string, string], quotes: [string, string], pick: Record<string, unknown>, reason = 'The newer record is what the code does.'): string {
  const head = { records, passages: records.map((record, i) => ({ record, quote: quotes[i] })), pick };
  return `---\n${JSON.stringify(head)}\n---\n\n## Why\n\nOne says only the feed leaves; the other sends events out.\n\n## Evidence\n\nThe code sends events to the broker today.\n\n## Pick\n\n${reason}\n\n## Against\n\nThe feed alone is simpler to secure.\n`;
}

/** Writes an accepted record to ARC. */
async function recordIn(t: TestApp, headers: Record<string, string>, title: string, decision: string, extra: Record<string, unknown> = {}): Promise<Decision> {
  const r = await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers, body: JSON.stringify({ ...BASE, title, decision, ...extra }) });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body['decision'] as Decision;
}

/** The ARC registry with four records, two pairs of which sit on the spine's seams. */
const spine = world(async (t) => {
  const me = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: me.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
  await recordIn(t, me.headers, 'Only the feed leaves the hub', 'Nothing leaves the hub but the change feed.');
  await recordIn(t, me.headers, 'Item events go to the broker', 'Every item event goes onto the broker through an outbox.');
  await recordIn(t, me.headers, 'No rule reads a label', 'No rule depends on what a label means.');
  await recordIn(t, me.headers, 'Size weighs the forecast', 'The size label weighs each item in the forecast.');
  const saved = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'spine', yaml: SPINE_YAML, pages: { 'pages/spine.md': spinePage() } }) });
  expect(saved.status).toBe(201);
  return {};
});

describe('conflicts between records', () => {
  let t: TestApp;
  let me: { headers: Record<string, string> };
  let bot: Agent;
  const record = (title: string, decision: string, extra: Record<string, unknown> = {}): Promise<Decision> => recordIn(t, me.headers, title, decision, extra);
  const settle = (n: number, body: Record<string, unknown>) => t.json(`/api/v1/conflicts/${n}/rule`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });

  beforeEach(async () => {
    t = await spine();
    me = await t.bearer('ada');
    bot = await agent(t, (await t.bearer('ada')).headers);
  });

  test('a seam is a bullet that starts with a bold name, with its indented lines, or a table row under its header', () => {
    const blocks = seamBlocks(spinePage());
    expect(blocks.map((b) => b.name)).toEqual(['Events leave the hub', 'Labels', 'Notices']);
    expect(blocks[0]!.text).toContain('ARC-3002');
  });

  test('a write that touches a seam names the records on it it changes, or says it changes none', async () => {
    const touching = { ...BASE, title: 'Feed reads are paged', decision: 'Reading the feed of ARC-3001 is paged.' };
    const refused = await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: me.headers, body: JSON.stringify(touching) });
    expect(refused.status).toBe(400);
    expect(String(refused.body['error'] ?? refused.body['message'])).toContain('ARC-3002 Item events go to the broker');
    expect(String(refused.body['error'] ?? refused.body['message'])).toContain('"Events leave the hub"');
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...touching, changes: 'none' }) })).status).toBe(201);
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...touching, title: 'Feed reads are capped', related: ['ARC-3001', 'ARC-3002'] }) })).status).toBe(201);
    // A change to what an accepted record decides is checked the same way; a wording fix is not.
    const edit = await bot.attempt('vantage_patch', { edits: [{ address: 'ARC-3003', old: 'No rule depends', new: 'No rule ever depends' }] });
    expect(edit.text).toContain('ARC-3004 Size weighs the forecast');
    expect(await bot.call('vantage_patch', { minor: true, edits: [{ address: 'ARC-3003', old: 'No rule depends', new: 'No rule ever depends' }] })).toContain('saved ARC-3003');
    // A question on the spine is not a seam: it puts no two records together.
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...BASE, title: 'Questions are open', decision: 'A plain bullet citing nothing on a seam.' }) })).status).toBe(201);
  });

  test('a long order comes in pages that each fit one read and name the read that goes on', () => {
    const blocks = Array.from({ length: 30 }, (_, i) => `### ARC-${3000 + i}\n${'x'.repeat(2_000)}`);
    const first = paged('ARC sweep', blocks, 'ARC#sweep', 1);
    expect(first.length).toBeLessThan(24_000);
    expect(first).toMatch(/--- page 1 of 3\. more: vantage_read ARC#sweep\.2 ---$/);
    const last = paged('ARC sweep', blocks, 'ARC#sweep', 3);
    expect(last).toContain('### ARC-3029');
    expect(last).toContain('the last');
    const all = [1, 2, 3].map((n) => paged('ARC sweep', blocks, 'ARC#sweep', n)).join('\n');
    for (let i = 0; i < 30; i += 1) expect(all).toContain(`### ARC-${3000 + i}\n`);
    expect(() => paged('ARC sweep', blocks, 'ARC#sweep', 4)).toThrow('has 3 pages');
  });

  test("the sweep's order names its pages and hands every accepted record oldest first, with what it decides and the records it names", async () => {
    const size = await record('Size is a field', 'Size is a field the forecast reads.\n\n### What this means for the code\n\n- The forecast reads the size field.', { decidedOn: '2026-11-20', changes: 'none' });
    // It amends ARC-3003, as a record written before amending stopped (VAN-3087) still does.
    await t.ctx.db.query("update decisions set amends = jsonb_build_array((select d.id from decisions d join decision_registries r on r.id = d.registry_id where r.prefix = 'ARC' and d.number = 3003)) where id = $1", [size.id]);
    const head = await bot.call('vantage_outline', { address: 'ARC#sweep' });
    expect(head).toMatch(/^ARC sweep: \d+ accepted records, oldest first, .* in 1 page: vantage_read ARC#sweep\./);
    expect(head).toContain('Open conflicts: none');
    const page = await bot.call('vantage_read', { addresses: ['ARC#sweep'] });
    expect(page.indexOf('### ARC-3001 Only the feed leaves the hub')).toBeLessThan(page.indexOf('### ARC-3002 Item events go to the broker'));
    expect(page.indexOf('### ARC-3004')).toBeLessThan(page.indexOf('Size is a field'));
    expect(page).toContain('Every item event goes onto the broker through an outbox.');
    expect(page).toMatch(/### ARC-3003 No rule reads a label\ndecided 2026-11-01; amended by: ARC-\d{4}/);
    expect(page).toMatch(/decided 2026-11-20; amends: ARC-3003\n\nSize is a field the forecast reads\./);
    // What a record means for the code, and its Context, stay out: the code is checked afterwards.
    expect(page).not.toContain('The forecast reads the size field.');
    expect(page).not.toContain('Why it was needed.');
  });

  test('an agent files a conflict with its passages and pick, checked against its records; only a person settles, and accepting amends in one act', async () => {
    const bad = await bot.attempt('vantage_write', { writes: [{ address: 'conflicts', text: conflictText(['ARC-3001', 'ARC-3002'], ['Only events leave the hub at all.', 'Every item event goes onto the broker'], { way: 'none', confidence: 'sure' }) }] });
    expect(bad.text).toContain('ARC-3001 does not say');
    const amend = { way: 'amend', keep: 'ARC-3002', amend: 'ARC-3001', old: 'Nothing leaves the hub but the change feed.', new: 'Only the change feed and item events on the broker (ARC-3002) leave the hub.', confidence: 'split' };
    expect(await bot.call('vantage_write', { writes: [{ address: 'conflicts', text: conflictText(['ARC-3001', 'ARC-3002'], ['Nothing leaves the hub but the change feed.', 'Every item event goes onto the broker'], amend) }] })).toContain('filed conflicts/1: ARC-3001 and ARC-3002, picked amend (split)');
    const again = await bot.attempt('vantage_write', { writes: [{ address: 'conflicts', text: conflictText(['ARC-3002', 'ARC-3001'], ['Every item event goes onto the broker', 'Nothing leaves the hub but the change feed.'], amend) }] });
    expect(again.text).toContain('conflicts/1 already holds');
    const text = await bot.call('vantage_read', { addresses: ['conflicts/1'] });
    expect(text).toContain('state: open');
    expect(text).toContain('keep: ARC-3002');
    expect(text).toContain('ada@example.com');
    expect(text).toContain('## Against');
    expect(await bot.call('vantage_outline', { address: 'conflicts' })).toContain('conflicts/1  open  ARC-3001 and ARC-3002; picked amend (split)');
    expect(await bot.call('vantage_read', { addresses: ['@me'] })).toContain('conflicts/1  ARC-3001 and ARC-3002  picked amend (split); you settle it');

    // Only a person who rules every record settles; a declined pick waits for a better one; accepting amends in one act.
    expect((await bot.attempt('vantage_patch', { edits: [{ address: 'conflicts/1', old: 'filed:', new: 'ruling: accept\nfiled:' }] })).text).toContain('stays with people');
    const declined = await settle(1, { decline: 'Name the outbox in the new words.' });
    expect(declined.status).toBe(200);
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('declined: Name the outbox in the new words.');
    expect(await bot.call('vantage_patch', { edits: [{ address: 'conflicts/1', old: 'on the broker (ARC-3002)', new: 'on the broker through its outbox (ARC-3002)' }] })).toContain('now picks amend (split)');
    const done = await settle(1, { accept: true });
    expect(done.status).toBe(200);
    expect(String(done.body['message'])).toContain('ARC-3001 amended; ARC-3002 stands');
    const amended = await bot.call('vantage_read', { addresses: ['ARC-3001'] });
    expect(amended).toContain('Only the change feed and item events on the broker through its outbox (ARC-3002) leave the hub.');
    expect(amended).toMatch(/related:\n  - ARC-3002/);
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('state: settled');
    expect((await settle(1, { accept: true })).status).toBe(409);
  });

  test('the agent that files a clash is its finder; one a person files names them, never the hub', async () => {
    const ada = (await t.bearer('ada')).principal;
    const text = conflictText(['ARC-3001', 'ARC-3002'], ['Nothing leaves the hub but the change feed.', 'Every item event goes onto the broker'], { way: 'none', confidence: 'split' });
    await fileRecordConflict(t.ctx, { ...ada, agent: { id: 'agent-1', label: 'vantage on laptop-1' }, surface: 'mcp' }, text, 'mcp');
    expect((await conflictsWaitingOn(t.ctx, ada, 10)).rows.map((r) => r.finder)).toEqual([{ agent: 'vantage on laptop-1' }]);
    await t.ctx.db.query('delete from standard_conflicts');
    await fileRecordConflict(t.ctx, ada, text, 'api');
    expect((await conflictsWaitingOn(t.ctx, ada, 10)).rows.map((r) => r.finder)).toEqual([{ person: 'ada@example.com' }]);
  });

  test('a pair ruled not a conflict is never raised again', async () => {
    const pick = { way: 'none', confidence: 'split' };
    await bot.call('vantage_write', { writes: [{ address: 'conflicts', text: conflictText(['ARC-3003', 'ARC-3004'], ['No rule depends on what a label means.', 'The size label weighs each item'], pick, 'Size is a field, not a label.') }] });
    expect((await settle(1, { none: '' })).status).toBe(400);
    expect((await settle(1, { none: 'Size is a field the forecast reads, not a label.' })).status).toBe(200);
    const again = await bot.attempt('vantage_write', { writes: [{ address: 'conflicts', text: conflictText(['ARC-3004', 'ARC-3003'], ['The size label weighs each item', 'No rule depends on what a label means.'], pick) }] });
    expect(again.text).toContain('was ruled not a conflict');
    expect(again.text).toContain('It is not raised again');
    expect(await bot.call('vantage_outline', { address: 'ARC#sweep' })).toContain('Ruled not a conflict, never raised again: conflicts/1 ARC-3003 and ARC-3004');
  });

  test('a clash its agent is sure of settles when filed with no person, and its ruler undoes it in one act (VAN-3190)', async () => {
    const a = await record('Caches live an hour', 'A cache entry lives one hour.', { changes: 'none' });
    const b = await record('Caches live a day', 'A cache entry lives one day.', { changes: 'none' });
    const pick = { way: 'amend', keep: b.ref, amend: a.ref, old: 'A cache entry lives one hour.', new: `A cache entry lives one day (${b.ref}).`, confidence: 'leaning' };
    expect(await bot.call('vantage_write', { writes: [{ address: 'conflicts', text: conflictText([a.ref, b.ref], ['lives one hour', 'lives one day'], pick) }] })).toContain('the hub settled it at once');
    expect(await bot.call('vantage_read', { addresses: [a.ref] })).toContain(`A cache entry lives one day (${b.ref}).`);
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('state: settled');
    // It asks its ruler nothing, and an agent never undoes it.
    expect(await bot.call('vantage_read', { addresses: ['@me'] })).not.toContain('conflicts/1  ');
    expect((await bot.attempt('vantage_patch', { edits: [{ address: 'conflicts/1', old: 'filed:', new: 'ruling: undo\nfiled:' }] })).isError).toBe(true);
    expect(await (await t.app.request('/conflicts/1', { headers: me.headers })).text()).toContain('Undo this fix');
    expect((await settle(1, { undo: true })).status).toBe(200);
    expect(await bot.call('vantage_read', { addresses: [a.ref] })).toContain('A cache entry lives one hour.');
    const open = await bot.call('vantage_read', { addresses: ['conflicts/1'] });
    expect(open).toContain('state: open');
    expect(open).toContain('declined: Its ruler undid the fix an agent made alone.');
    // A person's own ruling is never undone this way.
    expect((await settle(1, { none: 'They cover different caches.' })).status).toBe(200);
    expect((await settle(1, { undo: true })).status).toBe(409);
  });

  test('a blended record, accepted, supersedes every side', async () => {
    const a = await record('Retries are three', 'Every call retries three times.', { changes: 'none' });
    const b = await record('Retries back off', 'Every call backs off and retries five times.', { changes: 'none' });
    const blended = await t.json(`/api/v1/decisions/${a.ref}/supersede`, { method: 'POST', headers: me.headers, body: JSON.stringify({ ...BASE, ask: ASK, status: 'proposed', title: 'Retries back off three times', decision: 'Every call backs off and retries three times.', reverses: 'Every call retries three times.', changes: 'none' }) });
    expect(blended.status).toBe(201);
    const by = (blended.body['new'] as Decision).ref;
    await bot.call('vantage_write', { writes: [{ address: 'conflicts', text: conflictText([a.ref, b.ref], ['retries three times', 'retries five times'], { way: 'blend', by, confidence: 'sure' }, 'One record says both.') }] });
    const done = await settle(1, { accept: true });
    expect(done.status).toBe(200);
    expect(String(done.body['message'])).toContain(`${by} accepted; ${a.ref} and ${b.ref} superseded by it`);
    for (const ref of [a.ref, b.ref]) expect(await bot.call('vantage_read', { addresses: [`${ref}`] })).toContain(`superseded_by: ${by}`);
    expect(await bot.call('vantage_read', { addresses: [by] })).toContain('status: accepted');
    // The sides no longer stand, so the hub closed the clash in that write; the ruling that did it is the one kept.
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('ruling: blend\nruled_by: ada@example.com');
  });

  test("an agent in its person's session settles where the ruling policy says agents: true (VAN-2020)", async () => {
    const a = await record('Logs stay a week', 'Logs are kept seven days.', { changes: 'none' });
    const b = await record('Logs stay a month', 'Logs are kept thirty days.', { changes: 'none' });
    const pick = { way: 'amend', keep: b.ref, amend: a.ref, old: 'Logs are kept seven days.', new: `Logs are kept thirty days (${b.ref}).`, confidence: 'split' };
    expect(await bot.call('vantage_write', { writes: [{ address: 'conflicts', text: conflictText([a.ref, b.ref], ['kept seven days', 'kept thirty days'], pick) }] })).toContain('filed conflicts/1');
    const settleAsBot = (note = '') => bot.attempt('vantage_patch', { edits: [{ address: 'conflicts/1', old: 'filed:', new: `ruling: accept\n${note}filed:` }] });
    expect((await settleAsBot()).text).toContain('where the ruling policy says agents: true');
    expect((await t.json('/api/v1/policies/layer', { method: 'PUT', headers: me.headers, body: JSON.stringify({ layer: 'estate', policy: { agents: true } }) })).status).toBe(200);
    // Settling changes a Decision, so the agent sends its person's words (VAN-0015).
    expect((await settleAsBot()).text).toContain('send note: with what your person said');
    expect((await settleAsBot('note: Keep the logs thirty days.\n')).isError).toBe(false);
    expect(await bot.call('vantage_read', { addresses: [a.ref] })).toContain(`Logs are kept thirty days (${b.ref}).`);
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('state: settled');
  });
});

/** A challenge to one record (VAN-0015): filed with the passage, the better way, and the evidence; shown on the record; brought to its ruler as one ask; and never raised again once ruled to stand. */
function challengeText(record: string, quote: string, pick: Record<string, unknown>): string {
  const head = { records: [record], passages: [{ record, quote }], pick };
  return `---\n${JSON.stringify(head)}\n---\n\n## Why\n\nIts person wanted orders to stay safe, and the record as written no longer gets that.\n\n## Evidence\n\nThe last two outages began in the nightly copy.\n\n## Pick\n\nThe new way keeps what its person wanted and drops the copy.\n\n## Against\n\nThe record as it stands is already built.\n`;
}

/** One record with a Decision and a Design, and nothing filed against it. */
const copied = world(async (t) => {
  const me = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: me.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
  await recordIn(t, me.headers, 'Reports get a copy of orders', 'Orders are copied to the reports store each night. Reports never slow the shop.', { design: 'The copy runs at two in the morning.' });
  return {};
});

describe('a challenge to a record', () => {
  let t: TestApp;
  let me: { headers: Record<string, string> };
  let bot: Agent;
  const file = (text: string) => bot.attempt('vantage_write', { writes: [{ address: 'conflicts', text }] });
  const settle = (n: number, body: Record<string, unknown>) => t.json(`/api/v1/conflicts/${n}/rule`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
  const KEEP = { way: 'amend', old: 'Orders are copied to the reports store each night.', new: 'Reports read orders from the Shop API.', confidence: 'leaning' };
  const SLOW = { way: 'amend', old: 'Reports never slow the shop.', new: 'Reports never slow the shop, and hold no copy of orders.', confidence: 'leaning' };

  beforeEach(async () => {
    t = await copied();
    me = await t.bearer('ada');
    bot = await agent(t, (await t.bearer('ada')).headers);
  });

  test('is held to the Decision, shows on its record, reaches its ruler as one ask, and the ruler changes the record', async () => {
    // A Design binds nobody: an agent betters it where it is, and no ruling is asked.
    expect((await file(challengeText('ARC-3001', 'The copy runs at two in the morning.', { way: 'amend', old: 'The copy runs at two in the morning.', new: 'The copy runs at four.', confidence: 'sure' }))).text).toContain('no conflict and no ruling is needed');
    // A challenge names the better way; "I doubt it" is not one.
    expect((await file(challengeText('ARC-3001', 'Orders are copied to the reports store each night.', { way: 'none', confidence: 'split' }))).text).toContain('names the better way');
    const filed = await file(challengeText('ARC-3001', 'Orders are copied to the reports store each night.', KEEP));
    expect(filed.isError).toBe(false);
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).toMatch(/challenges:\n  - at: conflicts\/1\n    passage: Orders are copied to the reports store each night\.\n    better: Reports read orders from the Shop API\./);
    // The hub keeps the list: a write that carries it back changes nothing.
    expect(await bot.call('vantage_patch', { minor: true, edits: [{ address: 'ARC-3001', old: 'Reports never slow the shop.', new: 'Reports never slow down the shop.' }] })).toContain('saved ARC-3001');
    expect((await file(challengeText('ARC-3001', 'Reports never slow down the shop.', { way: 'amend', old: 'Reports never slow down the shop.', new: 'Reports never slow down the shop, and never hold a second copy of orders.', confidence: 'sure' }))).isError).toBe(false);
    const mine = await bot.call('vantage_read', { addresses: ['@me'] });
    expect(mine).toContain('conflicts/1  ARC-3001  2 challenges');
    expect(mine).not.toContain('conflicts/2  ARC-3001');
    expect((await settle(2, { accept: true })).status).toBe(200);
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).toContain('Reports never slow down the shop, and never hold a second copy of orders.');
  });

  test('ruled against, it is not raised again: the same one filed twice is refused with the ruling', async () => {
    expect((await file(challengeText('ARC-3001', 'Orders are copied to the reports store each night.', KEEP))).isError).toBe(false);
    expect((await settle(1, { none: 'The copy is what lets reports run when the shop is down.' })).status).toBe(200);
    const again = await file(challengeText('ARC-3001', 'Orders are copied to the reports store each night.', KEEP));
    expect(again.isError).toBe(true);
    expect(again.text).toContain('The copy is what lets reports run when the shop is down.');
    // Fewer of the same words are the same challenge.
    expect((await file(challengeText('ARC-3001', 'copied to the reports store', { ...KEEP, old: 'Orders are copied to the reports store each night.' }))).text).toContain('The same challenge is not raised again');
    // Its ruler may rule that it stands with no words: the challenge's own case for the record is the reason the next agent reads.
    expect((await file(challengeText('ARC-3001', SLOW.old, SLOW))).isError).toBe(false);
    expect((await settle(2, { none: '' })).status).toBe(200);
    expect((await file(challengeText('ARC-3001', SLOW.old, SLOW))).text).toContain('The record as it stands is already built.');
  });

  test('a better way of several passages is one challenge, and its ruler makes every change in one act', async () => {
    const changes = [{ old: KEEP.old, new: KEEP.new }, { old: SLOW.old, new: SLOW.new }];
    expect((await file(challengeText('ARC-3001', KEEP.old, { ...KEEP, changes }))).text).toContain('names its passages one way');
    expect((await file(challengeText('ARC-3001', KEEP.old, { way: 'amend', changes: [changes[0], { old: 'Reports are slow.', new: 'Reports are fast.' }], confidence: 'leaning' }))).isError).toBe(true);
    // One passage alone is told how to carry the rest, so its rulers rule once.
    expect((await file(challengeText('ARC-3001', KEEP.old, { way: 'amend', changes, confidence: 'leaning' }))).text).not.toContain('It changes one passage');
    expect(await bot.call('vantage_read', { addresses: ['conflicts/1'] })).toContain('changes:');
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).toContain('changes: 2');
    expect((await settle(1, { accept: true })).status).toBe(200);
    const text = await bot.call('vantage_read', { addresses: ['ARC-3001'] });
    expect(text).toContain(`${KEEP.new} ${SLOW.new}`);
  });

  test('one press rules every open challenge to a record: each change is made, or the record stands against them all', async () => {
    expect((await file(challengeText('ARC-3001', KEEP.old, KEEP))).text).toContain('It changes one passage');
    expect((await file(challengeText('ARC-3001', SLOW.old, SLOW))).isError).toBe(false);
    const done = await settle(1, { accept: true, all: true });
    expect(done.status).toBe(200);
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).toContain(`${KEEP.new} ${SLOW.new}`);
    expect(await bot.call('vantage_read', { addresses: ['@me'] })).not.toMatch(/conflicts\/\d/);
    // The other press: the record stands against every one, with no words.
    const back = { way: 'amend', old: KEEP.new, new: KEEP.old, confidence: 'leaning' };
    const hold = { way: 'amend', old: SLOW.new, new: SLOW.old, confidence: 'leaning' };
    expect((await file(challengeText('ARC-3001', back.old, back))).isError).toBe(false);
    expect((await file(challengeText('ARC-3001', hold.old, hold))).isError).toBe(false);
    expect((await settle(3, { none: '', all: true })).status).toBe(200);
    for (const n of [3, 4]) expect(await bot.call('vantage_read', { addresses: [`conflicts/${n}`] })).toContain('state: dismissed');
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).toContain(`${KEEP.new} ${SLOW.new}`);
  });

  test('a record replaced while it is challenged closes its challenges by itself, and is not challenged again', async () => {
    expect((await file(challengeText('ARC-3001', KEEP.old, KEEP))).isError).toBe(false);
    expect((await file(challengeText('ARC-3001', SLOW.old, SLOW))).isError).toBe(false);
    const next = await t.json('/api/v1/decisions/ARC-3001/supersede', { method: 'POST', headers: me.headers, body: JSON.stringify({ ...BASE, ask: ASK, title: 'Reports read the Shop API', decision: 'Reports read orders from the Shop API.', reverses: 'Orders are copied to the reports store each night.', changes: 'none' }) });
    expect(next.status).toBe(201);
    const by = (next.body['new'] as Decision).ref;
    for (const n of [1, 2]) {
      const closed = await bot.call('vantage_read', { addresses: [`conflicts/${n}`] });
      expect(closed).toContain('state: settled');
      expect(closed).toContain(`ARC-3001 was replaced by ${by}`);
      expect((await settle(n, { accept: true })).status).toBe(409);
    }
    expect(await bot.call('vantage_read', { addresses: ['@me'] })).not.toMatch(/conflicts\/\d/);
    expect(await bot.call('vantage_read', { addresses: ['ARC-3001'] })).not.toContain('challenges:');
    expect((await file(challengeText('ARC-3001', SLOW.old, { ...SLOW, new: 'Reports never slow the shop at all.' }))).text).toContain(`${by} replaced it`);
  });
});
