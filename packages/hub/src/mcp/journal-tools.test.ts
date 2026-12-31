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
import { world } from '../testing.ts';
import { agent } from './testing.ts';
import { journalRevision } from '../journal/store.ts';
import { JOURNAL_TOOLS } from './journal-tools.ts';
import { storedBundle } from '../documents/derived.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { enqueue } from '../worker/jobs.ts';
import { createWorker } from '../worker/loop.ts';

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
const storeLines = (s: string): string => s.replace(/^Path: .*$/gm, '{path}').replace(/^Verified (on disk|in Vantage)\.$/gm, '{verified}');

/** A hub where ada has signed in and written nothing. */
const hub = world(async (t) => ({ ada: (await t.bearer('ada')).headers }));

describe('the journal tool contract on the hub', () => {
  test("every step of the plugin's contract fixture answers the same", async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
    const a = await agent(t, me.headers);
    for (const step of fixture.steps) {
      const r = await a.attempt(step.tool, fill(step.args) as Record<string, unknown>);
      expect({ tool: step.tool, error: r.isError, answer: storeLines(r.text) }).toEqual({ tool: step.tool, error: step.error === true, answer: revs(step.answer) });
    }
    // Each page is a document of its own, in the folders its path names (VAN-3110).
    const docs = await a.call('vantage_outline', { address: '~' });
    // Its slug is its path, folders and all (VANW-911), and its title its first heading.
    expect(docs).toContain('/projects-alpha  Alpha  (pages)');
    expect(docs).toMatch(/\/career-goals-2027  2027 .* in career \/ goals/);
    expect(docs).toMatch(/\/system-my-preferences .* in Ops \/ _system/);
    expect(await a.call('vantage_read', { addresses: ['~/career-goals-2027/pages/goals/2027.md'] })).toContain('# 2027');
  });

  test('write_page writes pages that link each other in one call, each named where it is (VANW-911)', async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
    const a = await agent(t, me.headers, '?tools=journal');
    const empty = 'e3b0c44298fc';
    const pages = [
      { path: 'kb/start.md', revision: empty, page: '# Start here\n\nRead [the plan](view:kb-plan>plan) next.' },
      { path: 'kb/plan.md', revision: empty, page: '# The plan\n\nBack to [the start](view:kb-start>start).' },
    ];
    const one = await a.attempt('write_page', { pages });
    expect(one.isError).toBe(false);
    expect(one.text).toMatch(/^Wrote 2 pages\.\n\nWrote the page kb\/start\.md\..*\nPath: http\S+\/kb-start\nVerified in Vantage\./s);
    expect(one.text).toMatch(/Path: http\S+\/kb-plan\n/);
    const docs = await a.call('vantage_outline', { address: '~' });
    expect(docs).toContain('/kb-start  Start here  (pages)');
    expect(docs).toContain('/kb-plan  The plan  (pages)');
    // A link to a page nobody writes is still refused, and a page that moved writes none.
    const broken = await a.attempt('write_page', { pages: [{ path: 'kb/more.md', revision: empty, page: '# More\n\nSee [x](view:kb-none>x).' }] });
    expect(broken.isError).toBe(true);
    const stale = await a.attempt('write_page', { pages: [{ path: 'kb/new.md', revision: empty, page: '# New' }, { path: 'kb/plan.md', revision: empty, page: '# Plan' }] });
    expect(stale.text).toContain('the page changed since that revision');
    expect(await a.call('vantage_outline', { address: '~' })).not.toContain('/kb-new');
  });

  test('an imported folder keeps its links: each opens the page its path names wherever that page is filed, and one to no page is named', async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
    const a = await agent(t, me.headers);
    const worker = createWorker(t.ctx);
    const empty = 'e3b0c44298fc';
    const plan = '# Plan\n\n[Notes](notes/alpha.md), [the same](projects/notes/alpha.md), [roster](../people/roster.md#next-steps), [gone](gone.md), [web](https://example.com/plan.md).';
    const one = await a.attempt('write_page', {
      pages: [
        { path: 'follow-ups.md', revision: empty, page: '# Follow ups\n\n[Plan](projects/plan.md)' },
        { path: 'projects/plan.md', revision: empty, page: plan },
        { path: 'projects/notes/alpha.md', revision: empty, page: '# Alpha\n\n[Back](../plan.md)' },
      ],
    });
    expect(one.isError).toBe(false);
    // Pages of one call find each other; one still to come, and one that never will, are named by page and path.
    expect(one.text.match(/^.* links to .*$/gm)).toEqual(['projects/plan.md links to ../people/roster.md, gone.md, and no page is there. Write the page at that path, and the link opens it; or fix the path.']);
    const two = await a.attempt('write_page', { path: 'people/roster.md', revision: empty, page: '# Roster\n\n## Next steps\n\nHire.' });
    expect(two.text).not.toContain('links to');
    // The page reads back as it was written.
    expect(await a.call('read_page', { path: 'projects/plan.md' })).toContain(plan);
    const space = (await t.ctx.db.query<{ slug: string }>("select w.slug from workspaces w join documents d on d.workspace_id = w.id where d.slug = 'projects-plan'"))[0]!.slug;
    const links = async (doc: string): Promise<[string, string | undefined][]> => {
      await worker.drain();
      const id = (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [doc]))[0]!.id;
      const { bundle } = (await storedBundle(t.ctx, (await headVersion(t.ctx.db, (await documentById(t.ctx.db, id))!))!))!;
      return [...bundle.matchAll(/<a class=\\"v-([a-z-]+)\\"([^>]*)>/g)].map((m) => [m[1]!, /href=\\"([^"\\]*)/.exec(m[2]!)?.[1]]);
    };
    const PLAN = [['away', 'projects-notes-alpha#notes-alpha'], ['away', 'projects-notes-alpha#notes-alpha'], ['away', 'people-roster#roster/next-steps'], ['away-broken', undefined]];
    expect((await links('projects-plan')).slice(0, 4)).toEqual(PLAN as [string, string | undefined][]);
    expect(await links('follow-ups')).toEqual([['away', 'projects-plan#plan']]);
    expect(await links('projects-notes-alpha')).toEqual([['away', 'projects-plan#plan']]);
    // The check says the same of the page as it stands.
    const findings = await t.json(`/api/v1/workspaces/${space}/check`, { method: 'POST', headers: me.headers, body: JSON.stringify({ document: 'projects-plan', yaml: (await t.ctx.db.query<{ yaml: string }>("select v.yaml from versions v join documents d on d.head_version_id = v.id where d.slug = 'projects-plan'"))[0]!.yaml }) });
    expect(JSON.stringify(findings.body)).toContain('page pages/plan.md links to gone.md, and no page is there');
    // Sorted deeper inside its top folder the page is still the one its path names; out of it, no link finds it until it is back.
    const file = async (doc: string, folder: string | null): Promise<void> => {
      const id = (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [doc]))[0]!.id;
      const folderId = folder === null ? null : (await t.ctx.db.query<{ id: string }>('select id from folders where slug = $1 or name = $1', [folder]))[0]!.id;
      expect((await t.json(`/api/v1/documents/${id}/folder`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ folderId }) })).status).toBe(200);
    };
    await file('projects-plan', 'notes');
    expect((await links('projects-plan')).slice(0, 4)).toEqual(PLAN as [string, string | undefined][]);
    expect(await links('follow-ups')).toEqual([['away', 'projects-plan#plan']]);
    // The links of pages saved before the hub kept them are read once, and follow a page from then on.
    const kept = () => t.ctx.db.query("select source_id, place_id, target_id, target_ref, written_as from links where written_as like 'path:%' order by 1, 5");
    const before = await kept();
    expect(before.length).toBe(6);
    await t.ctx.db.query("delete from links where written_as like 'path:%'");
    await enqueue(t.ctx.db, { orgId: 'default', kind: 'page-links', payload: { after: '' } });
    await worker.drain();
    expect(await kept()).toEqual(before);
    await file('people-roster', null);
    expect((await links('projects-plan'))[2]).toEqual(['away-broken', undefined]);
    await file('people-roster', 'people');
    expect((await links('projects-plan'))[2]).toEqual(['away', 'people-roster#roster/next-steps']);
    // The page a link waited for is written: the link opens it, with no save of the page that links it.
    await a.call('write_page', { path: 'projects/gone.md', revision: empty, page: '# Back' });
    expect((await links('projects-plan'))[3]).toEqual(['away', 'projects-gone#gone']);
  });

  test('a journal client is listed the six tools, the reads marked read-only, and nobody writes a team journal', async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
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
    expect(team.text).toContain("space agent's journal job");
  });

  test('a long range of days answers a page at a time and names the call for the rest', async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
    const a = await agent(t, me.headers);
    const day = (i: number): string => `2026-10-${String(i).padStart(2, '0')}`;
    for (let i = 1; i <= 12; i++) await a.call('write_journal', { date: day(i), revision: 'e3b0c44298fc', page: `# Day ${i}\n\n${'w '.repeat(1500)}` });
    const first = await a.call('read_journal', { from: '2026-10-01', to: '2026-10-31' });
    expect(first.length).toBeLessThan(26_000);
    expect(first).toStartWith('The journal from 2026-10-01 to 2026-10-31: 12 days written, oldest first; this answer holds ');
    const next = /Read them with read_journal from (\S+) to 2026-10-31\.$/.exec(first)![1]!;
    expect(await a.call('read_journal', { from: next, to: '2026-10-31' })).toContain('# Day 12');
  });

  test('a long day takes edits on the whole stored day, and refuses a page composed from a cut read', async () => {
    const t = await hub();
    const me = { headers: t.made.ada };
    const a = await agent(t, me.headers);
    const long = `# 2026-10-01\n\n${Array.from({ length: 40 }, (_, i) => `## Subject ${i + 1}\n\n${'Words of the day. '.repeat(60)}`).join('\n\n')}\n\n## The tail\n\nThe last subject.`;
    await a.call('write_journal', { date: '2026-10-01', revision: 'e3b0c44298fc', page: long });
    const read = await a.attempt('read_journal', { date: '2026-10-01' });
    expect(read.text).toContain('--- stopped at the size limit');
    const revision = journalRevision(long);
    const cut = await a.attempt('write_journal', { date: '2026-10-01', revision, page: `${read.text.split('\n\n').slice(1).join('\n\n')}\n\n## New\n\nAdded.` });
    expect(cut.isError).toBe(true);
    expect(cut.text).toContain('composed from a cut read');
    const added = await a.attempt('write_journal', { date: '2026-10-01', revision, edits: [{ old: '', new: '## New\n\nAdded.' }] });
    expect(added.isError).toBe(false);
    // Every subject past the read limit is still on the stored day, and the new one follows the last.
    const tail = await a.call('vantage_find', { query: 'The last subject.', in: '~/journal/2026-10-01' });
    const newLine = await a.call('vantage_find', { query: 'Added.', in: '~/journal/2026-10-01' });
    const lineOf = (s: string): number => Number(/:(\d+): /.exec(s)![1]);
    expect(lineOf(newLine)).toBe(lineOf(tail) + 4);
  });

  test('edits land on the day as it stands with no revision or a stale one; a whole page still needs the one it read', async () => {
    const t = await hub();
    const a = await agent(t, t.made.ada);
    const day = '2026-11-30';
    await a.call('write_journal', { date: day, revision: 'e3b0c44298fc', page: '# Monday\n\n## Shipped\n\nThe store.\n\n## Decided\n\nOne page a day.' });
    expect((await a.attempt('write_journal', { date: day, edits: [{ old: 'The store.', new: 'The store and its tests.' }] })).isError).toBe(false);
    expect((await a.attempt('write_journal', { date: day, revision: 'e3b0c44298fc', edits: [{ old: 'One page a day.', new: 'One page a day, kept short.' }] })).isError).toBe(false);
    const stale = await a.attempt('write_journal', { date: day, revision: 'e3b0c44298fc', page: '# Blind' });
    expect(stale.text).toContain('the page changed since that revision');
    // A whole page with no revision makes a day that is not there, and answers one that is as it stands.
    expect((await a.attempt('write_journal', { date: day, page: '# Blind' })).text).toContain('the page changed since that revision');
    expect((await a.attempt('write_journal', { date: '2026-11-29', page: '# Sunday' })).isError).toBe(false);
    // A missed edit names the lines most like it.
    expect((await a.attempt('write_journal', { date: day, edits: [{ old: 'The store and tests.', new: 'x' }] })).text).toContain('Nearest lines: L5: The store and its tests.');
    const outline = await a.call('read_journal', { date: day, outline: true });
    expect(outline).toContain('Its subjects, in order:');
    expect(outline).toContain('- Shipped (');
    expect(outline).toContain('- Decided (');
    expect(await a.call('read_journal', { date: day, subject: 'Decided' })).toContain('## Decided\n\nOne page a day, kept short.');
    expect(await a.call('read_journal', { date: day, subject: 'Nowhere' })).toContain('No subject on the page is "Nowhere".');
  });
});
