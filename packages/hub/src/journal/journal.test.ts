import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { RUN_HEADER } from '@vantage/mcp';
import { testUser, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { EMPTY_REVISION, JOURNAL_DAY_MAX, dayText, dayVersions, journalDays, journalRevision, rollbackDay, writeDay } from './store.ts';

const DAY = '2026-11-30';

/** Ada with her own workspace, its journal empty. */
const ada = world(async (t) => {
  await t.bearer('ada');
  return {};
});
const rev = (text: string): string => /revision ([0-9a-f]{12})/.exec(text)![1]!;

describe('the journal store', () => {
  test("a day's revision is the journal contract's: the first 12 hex of the SHA-256 of the trimmed text", () => {
    expect(EMPTY_REVISION).toBe('e3b0c44298fc');
    expect(journalRevision('  # Monday\n\nShipped.\n\n')).toBe(createHash('sha256').update('# Monday\n\nShipped.').digest('hex').slice(0, 12));
  });

  test('every write is a version with its writer, and a rollback is a new version', async () => {
    const t = await ada();
    const { principal: p } = await testUser(t.ctx, 'ada');
    const ws = await workspaceAt(t.ctx, p, '~', 'author');
    const one = await writeDay(t.ctx, p, ws, DAY, '# One\n', { revision: undefined, surface: 'browser' });
    expect(one.status).toBe('saved');
    const first = one.state.head!.id;
    const two = await writeDay(t.ctx, { ...p, agent: { id: 'a1', label: 'claude on laptop-1' } }, ws, DAY, '# Two\n', { revision: one.state.revision, surface: 'mcp' });
    expect(two.status).toBe('saved');
    // A writer that read the first text finds the day moved: nothing saves, and it gets the day as it stands.
    const stale = await writeDay(t.ctx, p, ws, DAY, '# Mine\n', { revision: one.state.revision, surface: 'browser' });
    expect(stale).toMatchObject({ status: 'moved', state: { text: '# Two\n' } });
    const back = await rollbackDay(t.ctx, p, ws, DAY, first, { revision: two.state.revision, surface: 'browser' });
    expect(back.status).toBe('saved');
    expect((await dayText(t.ctx, ws, DAY)).text).toBe('# One\n');
    const versions = await dayVersions(t.ctx, ws.id, DAY);
    expect(versions.map((v) => [v.agent, v.surface, v.rollbackOf])).toEqual([
      [null, 'browser', first],
      ['claude on laptop-1', 'mcp', null],
      [null, 'browser', null],
    ]);
    expect(versions[0]!.author).toBeTruthy();
    // Another day keeps its own history.
    await writeDay(t.ctx, p, ws, '2026-11-29', 'other', { revision: undefined, surface: 'browser' });
    expect((await dayVersions(t.ctx, ws.id, DAY)).length).toBe(3);
    expect((await journalDays(t.ctx, ws.id, { from: '2026-11-30' })).map((d) => d.day)).toEqual([DAY]);
  });
});

describe('striking a journal day', () => {
  test('a strike leaves the words in no saved version and no stored text, and refuses words the day still holds or never held', async () => {
    const t = await ada();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const { principal: p } = await testUser(t.ctx, 'ada');
    const ws = await workspaceAt(t.ctx, p, '~', 'author');
    const aside = 'I hold no admin role there.';
    const one = await writeDay(t.ctx, p, ws, DAY, `# Monday\n\nShipped the API. ${aside}\n`, { revision: undefined, surface: 'browser' });
    const oldHash = (await t.ctx.db.query<{ hash: string }>('select hash from journal_versions where id = $1', [one.state.head!.id]))[0]!.hash;
    const strike = (text: string[]) => a.attempt('vantage_strike', { address: `~/journal/${DAY}`, text });
    expect((await strike([aside])).text).toContain('still holds text[0]');
    await writeDay(t.ctx, p, ws, DAY, '# Monday\n\nShipped the API.\n', { revision: one.state.revision, surface: 'browser' });
    expect((await strike([aside, 'never written'])).text).toContain('holds text[1]');

    expect(await strike([aside])).toEqual({ text: expect.stringContaining('Struck 1 passage from 1 saved version'), isError: false });
    const kept = await t.ctx.db.query<{ hash: string }>('select hash from journal_versions where workspace_id = $1 and day = $2', [ws.id, DAY]);
    const texts = await Promise.all(kept.map(async (v) => new TextDecoder().decode((await t.ctx.blob.get(`assets/${p.orgId}/${v.hash}`)) ?? new Uint8Array())));
    expect(texts.some((x) => x.includes(aside))).toBe(false);
    expect(texts.some((x) => x.includes('[struck]'))).toBe(true);
    // The old text leaves the page store.
    expect(await t.ctx.blob.get(`assets/${p.orgId}/${oldHash}`)).toBeFalsy();
    await a.client.close();
  });
});

describe('the journal through the five verbs', () => {
  test('reads, writes, outlines, patches, and refuses a write against a moved day', async () => {
    const t = await ada();
    const me = await t.bearer('ada');
    const a = await agent(t, { ...me.headers, [RUN_HEADER]: 'run-a' });
    const b = await agent(t, { ...me.headers, [RUN_HEADER]: 'run-b' });

    const empty = await a.call('vantage_read', { addresses: [`~/journal/${DAY}`] });
    expect(empty).toContain(`version ${EMPTY_REVISION}`);
    expect(await a.call('vantage_outline', { address: '~' })).toContain('/journal  the journal, 0 days written');

    const made = await a.call('vantage_write', { writes: [{ address: `~/journal/${DAY}`, text: '# Monday\n\nShipped the store.\n' }] });
    expect(made).toContain(`revision ${journalRevision('# Monday\n\nShipped the store.')}`);
    const ws = /saved (\S+)\/journal/.exec(made)![1]!;
    const days = await a.call('vantage_outline', { address: '~/journal' });
    expect(days).toContain(`${ws}/journal/${DAY}  ${'# Monday\n\nShipped the store.\n'.length} bytes`);

    // b never read the day, so a rewrite is refused until it does.
    expect((await b.attempt('vantage_write', { writes: [{ address: `~/journal/${DAY}`, text: 'blind' }] })).text).toContain('read it whole first');
    await b.call('vantage_read', { addresses: [`~/journal/${DAY}`] });
    await a.call('vantage_patch', { edits: [{ address: `~/journal/${DAY}`, old: 'Shipped the store.', new: 'Shipped the store and its tests.' }] });
    const moved = await b.attempt('vantage_write', { writes: [{ address: `~/journal/${DAY}`, text: '# Monday\n\nb wrote this.\n' }] });
    expect(moved.isError).toBe(true);
    expect(moved.text).toContain('nothing was saved');
    expect(moved.text).toContain('Shipped the store and its tests.');
    // The answer handed b the day whole, so its next write lands.
    expect(await b.call('vantage_write', { writes: [{ address: `~/journal/${DAY}`, text: '# Monday\n\nShipped the store and its tests. b added this.\n' }] })).toContain('saved');

    const versions = await a.call('vantage_read', { addresses: [`~/journal/${DAY}#versions`] });
    expect(versions.split('\n').filter((l) => /revision [0-9a-f]{12}/.test(l)).length).toBe(3);
    expect(await a.call('vantage_outline', { address: `~/journal/${DAY}` })).toContain('3 versions');
    expect(await a.call('vantage_find', { query: 'b added', in: '~/journal' })).toContain(`${ws}/journal/${DAY}:3:`);
    expect((await a.attempt('vantage_read', { addresses: ['~/journal/2026-02-30'] })).text).toContain('not a day');
  });

  test('a day up to 256 KB saves, a larger one is refused with its size, and a 170 KB day pages', async () => {
    const t = await ada();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const line = `${'x'.repeat(99)}\n`;
    const full = line.repeat(JOURNAL_DAY_MAX / 100) + 'y'.repeat(JOURNAL_DAY_MAX % 100);
    expect(Buffer.byteLength(full)).toBe(JOURNAL_DAY_MAX);
    expect(await a.call('vantage_write', { writes: [{ address: '~/journal/2026-11-01', text: full }] })).toContain('saved');
    const over = await a.attempt('vantage_write', { writes: [{ address: '~/journal/2026-11-02', text: `${full}z` }] });
    expect(over.isError).toBe(true);
    expect(over.text).toContain(`${(JOURNAL_DAY_MAX + 1).toLocaleString('en-US')} bytes`);

    const big = Array.from({ length: 1700 }, (_, i) => `line ${i + 1} ${'w'.repeat(90)}`).join('\n');
    expect(Buffer.byteLength(big)).toBeGreaterThan(170_000);
    await a.call('vantage_write', { writes: [{ address: '~/journal/2026-11-03', text: big }] });
    const first = await a.call('vantage_read', { addresses: ['~/journal/2026-11-03'] });
    expect(first.length).toBeLessThan(30_000);
    const next = /more: vantage_read \{"addresses":\["([^"]+)"\]\}/.exec(first)![1]!;
    expect(next).toMatch(/journal\/2026-11-03#L\d+-1700$/);
    expect(await a.call('vantage_read', { addresses: [next] })).toContain('line 300 ');
    // A change to one line of it sends only that line.
    expect(await a.call('vantage_patch', { edits: [{ address: '~/journal/2026-11-03#L1500-1500', old: 'line 1500 ', new: 'line 1500 (fixed) ' }] })).toContain('saved');
    expect(await a.call('vantage_read', { addresses: ['~/journal/2026-11-03#L1500-1500'] })).toContain('line 1500 (fixed)');
  });

  test('the outline pages by date range and names the call for older days', async () => {
    const t = await ada();
    const { principal: p } = await testUser(t.ctx, 'ada');
    const ws = await workspaceAt(t.ctx, p, '~', 'author');
    for (let i = 0; i < 130; i++) await writeDay(t.ctx, p, ws, new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), `day ${i}`, { revision: undefined, surface: 'browser' });
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const page = await a.call('vantage_outline', { address: '~/journal' });
    expect(page).toContain('130 days written');
    const more = /more: vantage_outline (\S+)/.exec(page)![1]!;
    expect(more).toBe(`${ws.slug}/journal#..2026-01-10`);
    expect((await a.call('vantage_outline', { address: more })).split('\n').filter((l) => l.includes('/journal/2026-')).length).toBe(10);
    expect(await a.call('vantage_outline', { address: '~/journal#2026-02' })).toContain('28 days written in #2026-02');
  });

  test('ops pages live in the ops document at the contract paths, nested ones too', async () => {
    const t = await ada();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/ops/follow-ups.md', text: '# Follow-ups\n' }, { address: '~/ops/projects/alpha/notes.md', text: '# Alpha\n' }] });
    expect(saved).toContain('/ops');
    expect(await a.call('vantage_read', { addresses: ['~/ops/projects/alpha/notes.md'] })).toContain('# Alpha');
    const outline = await a.call('vantage_outline', { address: '~/ops' });
    expect(outline).toContain('/ops/follow-ups.md');
    expect(outline).toContain('/ops/projects/alpha/notes.md');
    expect((await a.attempt('vantage_write', { writes: [{ address: '~/ops/journal/2026-11/2026-11-30.md', text: 'x' }] })).text).toContain('journal');
  });

  test('a team space keeps no journal until its owner turns one on, and nobody writes it until its owner lets them', async () => {
    const t = await ada();
    const me = await t.bearer('ada');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team', slug: 'team' }) });
    const a = await agent(t, me.headers);
    expect((await a.attempt('vantage_read', { addresses: [`team/journal/${DAY}`] })).text).toContain('keeps no journal');
    expect((await t.json('/api/v1/workspaces/team', { method: 'PATCH', headers: me.headers, body: JSON.stringify({ settings: { journal: 'on' } }) })).status).toBe(200);
    expect(await a.call('vantage_read', { addresses: [`team/journal/${DAY}`] })).toContain(`version ${EMPTY_REVISION}`);
    expect(await a.call('vantage_outline', { address: 'team' })).toContain('team/journal  the journal');
    expect((await a.attempt('vantage_write', { writes: [{ address: `team/journal/${DAY}`, text: 'x' }] })).text).toContain('journal: member writers');
  });
});
