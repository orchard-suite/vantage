/** Misses are counted against whoever wrote the card (VAN-0014 point 9): an Explain press, a card left for a conversation, and an ask the hub refused as written. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { questionOf } from '../desk/stage.ts';
import { gatherFacts } from '../insights/facts.ts';
import { cardMisses } from '../insights/detectors/card-misses.ts';
import { findItem } from './access.ts';
import { cardMeasures, writerMisses } from './card-misses.ts';
import { orphanQuestion } from './hub-questions.ts';
import { itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { ask, hubAsksOf } from './questions.ts';
import { stateById } from './store.ts';
import { put } from './write.ts';
import { backlogCounts, backlogTurn } from '../desk/title-backlog.ts';
import { titleJudgeSetting, writeTitleJudge, type JsonAsk } from '../writing/title-judge.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const SHAPE = { header: 'Region', why: 'The deploy waits on it.', words: true, asks: 'yours' } as const;

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Show the cached prices', owner: 'me' }, 'p2');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
  const cardId = async (key: string) => (await questionOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, key))).card.id!;
  const back = (key: string, card: string) => t.json(`/api/v1/cards/${key}/back`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ card }) });
  return { t, ada, agent, cardId, back };
}

describe('misses on cards', () => {
  test('a refused ask, a card left for a conversation, and a question the hub wrote each count against their writer', async () => {
    const { t, ada, agent, cardId, back } = await world();
    const org = ada.principal.orgId;
    // The agent asks twice; one ask is refused as written, and nothing of it reaches a person.
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', SHAPE);
    await ask(t.ctx, agent, 'ADA-2', 'Which page shows the prices?', 'a2', { ...SHAPE, header: 'Page' });
    expect(ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a3', { header: 'Region' })).rejects.toThrow('a question says why');
    expect(await writerMisses(t.ctx.db, org)).toEqual([{ writer: { kind: 'agent', name: 'claude-code on laptop-1' }, questions: 2, misses: 1, by: { explain: 0, 'question-back': 0, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0 }, items: ['ADA-1'] }]);

    // The person leaves a card for a conversation: the question stays open, and the card's writer takes the miss.
    const id = await cardId('ADA-2');
    expect((await back('ADA-2', id)).status).toBe(204);
    expect((await back('ADA-2', 'no-such-card')).status).toBe(409);
    expect((await findItem(t.ctx, ada.principal, 'ADA-2')).item.questions.map((q) => q.id)).toEqual([id]);

    // A card of the hub's own is named by its title.
    const { item, kind } = await findItem(t.ctx, ada.principal, 'ADA-1');
    await itemTransaction(t.ctx.db, async (tx) => {
      const s = (await stateById(tx, item.id, true))!;
      const members = await membersOf(tx, s.orgId, kind.definition);
      await hubAsksOf(tx, s.orgId, s, [s.owner!], orphanQuestion('ADA-1'), (x) => namedBy(kind.definition, x, members));
    });

    const [top, ...rest] = await writerMisses(t.ctx.db, org);
    expect(rest).toEqual([]);
    expect(top).toEqual({ writer: { kind: 'agent', name: 'claude-code on laptop-1' }, questions: 2, misses: 2, by: { explain: 0, 'question-back': 1, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0 }, items: ['ADA-1', 'ADA-2'] });
    // The telemetry reads the same week by kind of writer: questions beside misses, so a board draws misses per hundred, and the reading each asked (VAN-0028).
    expect(await cardMeasures(t.ctx.db)).toEqual([
      { org, writer: 'agent', questions: 2, words: expect.any(Number), misses: { explain: 0, 'question-back': 1, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0 } },
      { org, writer: 'hub', questions: 1, words: 152, misses: { explain: 0, 'question-back': 0, 'refused-ask': 0, 'cold-read': 0, 'cold-title': 0 } },
    ]);
    // The insight names that writer.
    const found = cardMisses.detect(await gatherFacts(t.ctx.db, org));
    expect(found.map((f) => f.title)).toEqual(['An agent wrote the most questions people could not act on this week']);
  });

  test("the daily cold reader reads each open card an agent wrote once, and one that fails counts against its writer (VAN-0014 point 5)", async () => {
    const { t, ada, agent, cardId } = await world();
    const lead = await t.bearer('lead', { admin: true });
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', SHAPE);
    // A person's own question is not an agent's card.
    await ask(t.ctx, ada.principal, 'ADA-2', 'Which page shows the prices?', 'a2', { ...SHAPE, header: 'Page' });
    const unread = async () => (await t.json('/api/v1/cards/unread', { headers: lead.headers })).body['cards'] as { item: string; card: string; text: string }[];
    const id = await cardId('ADA-1');
    const cards = await unread();
    expect(cards.map((c) => [c.item, c.card])).toEqual([['ADA-1', id]]);
    expect(cards[0]!.text).toContain('Title of the card: Region');
    expect(cards[0]!.text).toContain('It offers no choices: the reader answers in their own words.');
    // Only a platform admin reads the day's cards or keeps a verdict.
    const bob = await t.bearer('bob', { admin: false });
    expect((await t.json('/api/v1/cards/unread', { headers: bob.headers })).status).toBe(403);
    const keep = (headers: Record<string, string>, pass: boolean) => t.json('/api/v1/cards/ADA-1/read', { method: 'POST', headers, body: JSON.stringify({ card: id, pass, why: 'The box says nothing of what a typed word would do.' }) });
    expect((await keep(bob.headers, false)).status).toBe(403);
    expect((await keep(lead.headers, false)).status).toBe(204);
    // A card is read once: it is not offered again, and a second verdict changes nothing.
    expect(await unread()).toEqual([]);
    expect((await keep(lead.headers, false)).status).toBe(204);
    expect(await t.ctx.db.query('select miss, writer_kind, writer_name from card_misses')).toEqual([{ miss: 'cold-read', writer_kind: 'agent', writer_name: 'claude-code on laptop-1' }]);
    expect(await t.ctx.db.query('select pass from card_reads')).toEqual([{ pass: false }]);
  });
  test("the daily reader reads each title an agent wrote once; one that fails counts against its writer and takes the reader's rewrite (VAN-0023)", async () => {
    const { t, ada, agent } = await world();
    const lead = await t.bearer('lead', { admin: true });
    const made = await put(t.ctx, agent, { kind: 'SW', title: 'Prices ride the cache path' }, 'a1');
    const unread = async (all = false) => ((await t.json(`/api/v1/titles/unread${all ? '?all=true' : ''}`, { headers: lead.headers })).body['titles'] as { ref: string }[]).map((x) => x.ref);
    // A person's own titles wait for the one run over the whole backlog.
    expect(await unread()).toEqual([made.key]);
    expect(await unread(true)).toEqual(['ADA-1', 'ADA-2', made.key]);
    const bob = await t.bearer('bob', { admin: false });
    expect((await t.json('/api/v1/titles/unread', { headers: bob.headers })).status).toBe(403);
    const read = (title: string) => t.json('/api/v1/titles/read', { method: 'POST', headers: lead.headers, body: JSON.stringify({ what: 'item', ref: made.key, title, pass: false, why: '"cache path" names no result', rewrite: 'Shoppers see prices at once, read from the cache' }) });
    const long = await t.json('/api/v1/titles/read', { method: 'POST', headers: lead.headers, body: JSON.stringify({ what: 'item', ref: made.key, title: 'Prices ride the cache path', pass: false, why: 'no result', rewrite: `${'Shoppers see prices at once '.repeat(4)}` }) });
    expect(long.body).toMatchObject({ done: 'kept', refused: 'the rewrite is 111 characters; a title is at most 80' });
    // A failed title waits for the backlog run until a rewrite lands, and counts as one miss.
    expect(await unread(true)).toContain(made.key);
    expect((await read('Prices ride the cache path')).body['done']).toBe('mended');
    const f = await findItem(t.ctx, ada.principal, made.key);
    expect(f.item.title).toBe('Shoppers see prices at once, read from the cache');
    const [kept] = await t.ctx.db.query<{ data: { text: string } }>("select data from item_events where item_id = $1 and type = 'noted'", [f.item.id]);
    expect(kept!.data.text).toContain('It was: "Prices ride the cache path"');
    expect(await t.ctx.db.query('select miss, writer_kind, writer_name from card_misses')).toEqual([{ miss: 'cold-title', writer_kind: 'agent', writer_name: 'claude-code on laptop-1' }]);
    // The rewrite is read, and a verdict on words the item no longer holds is refused.
    expect(await unread()).toEqual([]);
    expect((await read('Prices ride the cache path')).status).toBe(409);
    // A title a later read passes leaves the backlog run, or it would be offered again forever.
    const verdict = (pass: boolean) => t.json('/api/v1/titles/read', { method: 'POST', headers: lead.headers, body: JSON.stringify({ what: 'item', ref: 'ADA-1', title: 'Cache the prices', pass, why: 'x' }) });
    await verdict(false);
    expect((await verdict(true)).body['done']).toBe('kept');
    expect(await unread(true)).not.toContain('ADA-1');
  });
  test("the backlog rewords every title an agent set outside a mirror's spaces, never a person's, as the admin who turned it on, and turns itself off when none is left (VAN-0023)", async () => {
    const { t, ada, agent } = await world();
    const lead = await t.bearer('lead', { admin: true });
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Jira copy', slug: 'jira-copy' }) });
    const copy = (made.body['workspace'] as { id: string; slug: string }) ?? (made.body as { id: string; slug: string });
    expect((await t.json(`/api/v1/workspaces/${copy.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK.replace('SW', 'JC') }) })).status).toBe(201);
    const mirrored = await put(t.ctx, agent, { kind: 'JC', title: 'Cache warm path' }, 'm1');
    const agents = await put(t.ctx, agent, { kind: 'SW', title: 'Prices ride the cache path' }, 'g1');
    const [kind] = await t.ctx.db.query<{ id: string }>('select k.id from item_kinds k join items i on i.kind_id = k.id where i.key = $1', [mirrored.key]);
    await t.ctx.db.query("insert into workspace_mirrors (workspace_id, org_id, tracker, site, project, kind_id, mapping, live) select id, org_id, 'jira', 'site', 'JC', $2, '', false from workspaces where slug = $1", [copy.slug, kind!.id]);
    // The judge reads a title naming the cache as unclear; the writer's rewrite passes it.
    const ask: JsonAsk = async (r) => {
      const n = (r.prompt.match(/<title n=/g) ?? []).length;
      const titles = [...r.prompt.matchAll(/<title n="(\d+)"[^>]*>\n?([^<\n]*)/g)].map((m) => m[2]!);
      if ('verdicts' in (r.schema['properties'] as object)) return { verdicts: titles.map((x, i) => ({ n: i + 1, means: /cache/i.test(x) ? 'Something about a cache' : 'Shoppers see prices', pass: !/cache/i.test(x), unclear: /cache/i.test(x) ? ['cache'] : [] })) };
      return { titles: Array.from({ length: n }, (_, i) => ({ n: i + 1, title: `Shoppers see prices at once on page ${i + 1}` })) };
    };
    const ctx = { ...t.ctx, ai: undefined };
    await writeTitleJudge(ctx, lead.principal, { on: true, backlog: true }, 'api');
    const s = await titleJudgeSetting(ctx, lead.principal.orgId);
    expect(s.by).toBe(lead.principal.userId);
    expect(await backlogCounts(ctx, lead.principal.orgId)).toEqual({ reworded: 0, left: 1 });
    expect(await backlogTurn(ctx, lead.principal, s, ask, new Map())).toEqual({ read: 1, mended: 1, done: false });
    expect((await findItem(t.ctx, ada.principal, agents.key)).item.title).toBe('Shoppers see prices at once on page 1');
    // A person's own title, and a mirror's, are never touched.
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.title).toBe('Cache the prices');
    expect((await findItem(t.ctx, ada.principal, mirrored.key)).item.title).toBe('Cache warm path');
    expect(await backlogTurn(ctx, lead.principal, s, ask, new Map())).toEqual({ read: 0, mended: 0, done: true });
    expect((await titleJudgeSetting(ctx, lead.principal.orgId)).backlog).toBe(false);
    expect(await backlogCounts(ctx, lead.principal.orgId)).toEqual({ reworded: 1, left: 0 });
  });
});
