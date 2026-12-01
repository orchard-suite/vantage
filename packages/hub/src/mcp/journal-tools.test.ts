/**
 * The journal tool contract on the hub (VAN-5015): the journal plugin's
 * own contract fixture, run against the hub's six tools. The fixture is a
 * copy of the plugin's testdata/contract.json; refresh it when the plugin's
 * contract changes, and both stores keep giving the same answers.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { testApp } from '../testing.ts';
import { agent } from './testing.ts';
import { journalRevision } from '../journal/store.ts';
import { JOURNAL_TOOLS } from './journal-tools.ts';

interface Step {
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly answer: string;
  readonly error?: boolean;
}

const fixture = JSON.parse(readFileSync(join(import.meta.dir, '../journal/contract.fixture.json'), 'utf8')) as { steps: Step[] };

/** A fixture text with each {rev:TEXT} as that text's revision. */
const revs = (s: string): string => s.replace(/\{rev:([\s\S]*?)\}(?=[.)\n"]|$)/g, (_, t: string) => journalRevision(t));
const fill = (v: unknown): unknown => (typeof v === 'string' ? revs(v) : Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v);
/** An answer with the lines that name the store as the fixture writes them. */
const storeLines = (s: string): string => s.replace(/^Path: .*$/m, '{path}').replace(/^Verified (on disk|in Vantage)\.$/m, '{verified}');

describe('the journal tool contract on the hub', () => {
  test("every step of the plugin's contract fixture answers the same", async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    for (const step of fixture.steps) {
      const r = await a.attempt(step.tool, fill(step.args) as Record<string, unknown>);
      expect({ tool: step.tool, error: r.isError, answer: storeLines(r.text) }).toEqual({ tool: step.tool, error: step.error === true, answer: revs(step.answer) });
    }
    // Each top-level folder is a pages document of the workspace, and the rest sit in ops.
    const docs = await a.call('vantage_outline', { address: '~' });
    for (const d of ['/ops', '/projects', '/career']) expect(docs).toContain(d);
    expect(await a.call('vantage_read', { addresses: ['~/career/pages/goals/2027.md'] })).toContain('# 2027');
    expect(await a.call('vantage_read', { addresses: ['~/ops/pages/_system/my-preferences.md'] })).toContain('# Preferences');
    await t.ctx.db.close();
  });

  test('a journal client is listed the six tools, the reads marked read-only, and nobody writes a team journal', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers, '?tools=journal');
    const tools = new Map((await a.client.listTools()).tools.map((x: Tool) => [x.name, x]));
    for (const name of JOURNAL_TOOLS) expect(tools.has(name)).toBe(true);
    expect(['estate', 'read_journal', 'list_pages', 'read_page'].map((n) => tools.get(n)!.annotations?.readOnlyHint)).toEqual([true, true, true, true]);
    expect(['write_journal', 'write_page'].map((n) => tools.get(n)!.annotations?.readOnlyHint)).toEqual([undefined, undefined]);
    const estate = await a.call('estate');
    expect(estate).toMatch(/^Journal: http\S+\?tab=journal$/m);
    expect(estate).toContain('Vantage hub: ');
    // A section journal names a team workspace, and nobody writes a team journal yet.
    const crew = await t.json('/api/v1/workspaces', { method: 'POST', body: JSON.stringify({ name: 'Crew' }), headers: me.headers });
    await t.json(`/api/v1/workspaces/${String(crew.body['slug'])}`, { method: 'PATCH', body: JSON.stringify({ settings: { journal: 'on' } }), headers: me.headers });
    expect(await a.call('estate')).toContain(`Section journals: ${String(crew.body['slug'])}`);
    const team = await a.attempt('write_journal', { journal: String(crew.body['slug']), date: '2026-11-30', revision: 'e3b0c44298fc', page: 'x' });
    expect(team).toMatchObject({ isError: true });
    expect(team.text).toContain("workspace agent's journal job");
    await t.ctx.db.close();
  });

  test('a long range of days answers a page at a time and names the call for the rest', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const day = (i: number): string => `2026-10-${String(i).padStart(2, '0')}`;
    for (let i = 1; i <= 12; i++) await a.call('write_journal', { date: day(i), revision: 'e3b0c44298fc', page: `# Day ${i}\n\n${'w '.repeat(1500)}` });
    const first = await a.call('read_journal', { from: '2026-10-01', to: '2026-10-31' });
    expect(first.length).toBeLessThan(26_000);
    expect(first).toStartWith('The journal from 2026-10-01 to 2026-10-31: 12 days written, oldest first; this answer holds ');
    const next = /Read them with read_journal from (\S+) to 2026-10-31\.$/.exec(first)![1]!;
    expect(await a.call('read_journal', { from: next, to: '2026-10-31' })).toContain('# Day 12');
    await t.ctx.db.close();
  });
});
