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
import { cardTurn } from '../desk/card-pass.ts';
import { backlogCounts, titleTurn } from '../desk/title-pass.ts';
import type { ModelProvider } from '../revise/provider.ts';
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
    expect(ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a3', { header: 'Region' })).rejects.toThrow('a question says what led here (why)');
    expect(await writerMisses(t.ctx.db, org)).toEqual([{ writer: { kind: 'agent', name: 'claude-code on laptop-1' }, questions: 2, misses: 1, by: { explain: 0, 'question-back': 0, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 }, items: ['ADA-1'] }]);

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
    expect(top).toEqual({ writer: { kind: 'agent', name: 'claude-code on laptop-1' }, questions: 2, misses: 2, by: { explain: 0, 'question-back': 1, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 }, items: ['ADA-1', 'ADA-2'] });
    // The telemetry reads the same week by kind of writer: questions beside misses, so a board draws misses per hundred, and the reading each asked (VAN-0028).
    expect(await cardMeasures(t.ctx.db)).toEqual([
      { org, writer: 'agent', questions: 2, words: expect.any(Number), misses: { explain: 0, 'question-back': 1, 'refused-ask': 1, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 } },
      { org, writer: 'hub', questions: 1, words: 146, misses: { explain: 0, 'question-back': 0, 'refused-ask': 0, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 } },
    ]);
    // The insight names that writer.
    const found = cardMisses.detect(await gatherFacts(t.ctx.db, org));
    expect(found.map((f) => f.title)).toEqual(['An agent wrote the most questions people could not act on this week']);
  });

  test("the card pass reads each open card an agent wrote once, says an unclear one again with both wordings kept, and leaves a card alone while the judge is down or the card is a person's (VAN-0014 point 5)", async () => {
    const { t, ada, agent } = await world();
    const orgId = ada.principal.orgId;
    const PLAIN = 'Which part of the country should the saved prices sit in?';
    let down = true;
    const judged: string[] = [];
    const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
    const ai: ModelProvider = {
      defaultModel: 'claude-haiku-5-5',
      models: async () => ['claude-haiku-5-5'],
      ask: async (r) => {
        if (down) throw new Error('the model API did not answer');
        // The writer is asked for pieces, and gives each back as it was but the question.
        if ('pieces' in (r.tool!.schema['properties'] as object)) return { input: { pieces: [...r.prompt.matchAll(/<piece at="([^"]+)"[^>]*>([^<]*)</g)].map(([, at, text]) => ({ at, text: at === 'ask' ? PLAIN : text })) }, usage };
        judged.push(r.prompt);
        const ok = r.prompt.includes(PLAIN);
        return { input: { means: 'Something about a cache', points: [1, 2, 3, 4, 5, 6, 9].map((n) => ({ n, met: ok || n !== 1, ...(ok || n !== 1 ? {} : { words: ['holds the cache'] }) })) }, usage };
      },
    };
    const ctx = { ...t.ctx, ai };
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', SHAPE);
    await ask(t.ctx, ada.principal, 'ADA-2', 'Which page holds the cache?', 'a2', { ...SHAPE, header: 'Page' });
    // Off, nothing is read; down, the card waits for the judge and is never left unread for good.
    expect(await cardTurn(ctx, orgId)).toEqual({ read: 0, mended: 0 });
    await writeTitleJudge(ctx, ada.principal, { on: true }, 'api');
    const tried = new Map<string, number>();
    for (let i = 0; i < 4; i++) expect(await cardTurn(ctx, orgId, tried)).toEqual({ read: 0, mended: 0 });
    down = false;
    expect(await cardTurn(ctx, orgId, tried)).toEqual({ read: 1, mended: 1 });
    expect(judged[0]).toContain('Which region holds the cache?');
    const card = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.questions[0]!;
    expect([card.text, card.header]).toEqual([PLAIN, 'Region']);
    expect(await t.ctx.db.query('select was from words_first')).toEqual([{ was: { ask: 'Which region holds the cache?' } }]);
    expect(await t.ctx.db.query('select miss, writer_name from card_misses')).toEqual([{ miss: 'cold-read', writer_name: 'claude-code on laptop-1' }]);
    // Once is enough, and a person's own card was never read.
    expect(await cardTurn(ctx, orgId, tried)).toEqual({ read: 0, mended: 0 });
    expect(judged.join('\n')).not.toContain('Which page');
  });
  test("the title pass reads a new title from an agent or a proposal by itself, and again when its opening changes; the backlog reads the rest, never a mirror's or another person's (VAN-3150)", async () => {
    const { t, ada, agent } = await world();
    const lead = await t.bearer('lead', { admin: true });
    const orgId = lead.principal.orgId;
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Jira copy', slug: 'jira-copy' }) });
    const copy = (made.body['workspace'] as { id: string; slug: string }) ?? (made.body as { id: string; slug: string });
    expect((await t.json(`/api/v1/workspaces/${copy.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK.replace('SW', 'JC') }) })).status).toBe(201);
    const mirrored = await put(t.ctx, agent, { kind: 'JC', title: 'Cache warm path' }, 'm1');
    const agents = await put(t.ctx, agent, { kind: 'SW', title: 'Prices ride the cache path', body: 'Shoppers see prices at once.' }, 'g1');
    const old = await put(t.ctx, agent, { kind: 'SW', title: 'Carts ride the cache path' }, 'g2');
    const leads = await put(t.ctx, ada.principal, { kind: 'SW', title: 'Stock rides the cache path' }, 'g3');
    // An old title waits for the backlog, whoever set it.
    await t.ctx.db.query("update item_events set at = now() - interval '9 days' where item_id = (select id from items where key = $1)", [old.key]);
    const [kind] = await t.ctx.db.query<{ id: string }>('select k.id from item_kinds k join items i on i.kind_id = k.id where i.key = $1', [mirrored.key]);
    await t.ctx.db.query("insert into workspace_mirrors (workspace_id, org_id, tracker, site, project, kind_id, mapping, live) select id, org_id, 'jira', 'site', 'JC', $2, '', false from workspaces where slug = $1", [copy.slug, kind!.id]);
    // The judge fails a title that names the cache, and one whose opening names another thing; the writer's own pass.
    const seen: string[] = [];
    const ask: JsonAsk = async (r) => {
      const rows = [...r.prompt.matchAll(/<title n="(\d+)"[^>]*>\n?([^<\n]*)([\s\S]*?)<\/title>/g)].map((m) => ({ n: Number(m[1]), title: m[2]!, rest: m[3]! }));
      if ('titles' in (r.schema['properties'] as object)) return { titles: rows.map((x) => ({ n: x.n, title: /<under>[^<]*receipt/.test(x.rest) ? 'Shoppers get a receipt' : `Shoppers see it at once, not ${x.title.split(' ')[0]}` })) };
      seen.push(...rows.map((x) => x.title));
      return { verdicts: rows.map((x) => ({ n: x.n, means: 'x', unclear: /cache/.test(x.title) ? ['cache path'] : [], once: true, same: !/receipt/.test(x.rest) || /receipt/.test(x.title), differs: 'the line is about a receipt' })) };
    };
    const ctx = { ...t.ctx, ai: undefined };
    const titleOf = async (key: string): Promise<string> => (await findItem(t.ctx, ada.principal, key)).item.title;
    const turn = async () => titleTurn(ctx, orgId, await titleJudgeSetting(ctx, orgId), ask, new Map());
    await writeTitleJudge(ctx, lead.principal, { on: true }, 'api');
    expect(await turn()).toEqual({ read: 1, mended: 1, done: false });
    expect(await titleOf(agents.key)).toBe('Shoppers see it at once, not Prices');
    // The change is the hub's, one event with no note, and a miss against the agent that wrote the old words.
    const events = await t.ctx.db.query<{ type: string; by: string }>("select type, actor_kind as by from item_events where item_id = (select id from items where key = $1) order by position", [agents.key]);
    expect(events.at(-1)).toEqual({ type: 'changed', by: 'system' });
    expect(await t.ctx.db.query('select miss, writer_name from card_misses')).toEqual([{ miss: 'cold-title', writer_name: 'claude-code on laptop-1' }]);
    // Read once: nothing is left until its opening says something else.
    expect((await turn()).done).toBe(true);
    await put(t.ctx, agent, { item: agents.key, body: 'Shoppers get a receipt by mail.' }, 'g4');
    expect(await turn()).toEqual({ read: 1, mended: 1, done: false });
    expect(await titleOf(agents.key)).toBe('Shoppers get a receipt');
    // The backlog reads what is left in the spaces it names; the admin's own words only when they ask, and another person's never.
    await writeTitleJudge(ctx, lead.principal, { on: true, backlog: true, mine: true, spaces: ['no-such-space'] }, 'api');
    expect((await turn()).done).toBe(true);
    expect((await titleJudgeSetting(ctx, orgId)).backlog).toBe(false);
    await writeTitleJudge(ctx, lead.principal, { on: true, backlog: true, mine: true }, 'api');
    expect((await backlogCounts(ctx, orgId, await titleJudgeSetting(ctx, orgId))).left).toBe(1);
    expect(await turn()).toEqual({ read: 1, mended: 1, done: false });
    expect(await titleOf(old.key)).toBe('Shoppers see it at once, not Carts');
    expect([await titleOf(leads.key), await titleOf('ADA-1'), await titleOf(mirrored.key)]).toEqual(['Stock rides the cache path', 'Cache the prices', 'Cache warm path']);
    expect(seen).not.toContain('Cache warm path');
  });
});
