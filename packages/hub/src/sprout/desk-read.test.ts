/** The Desk arrives read (VAN-5042 point 13): once each morning, one call, a pick and a reason on each card, nothing pressed. */
import { describe, expect, test } from 'bun:test';
import { bare, world } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';
import type { DeskModel } from '../web/desk-model.ts';
import { setOrgSetting } from '../org-settings.ts';
import { findItem } from '../tracking/access.ts';
import { readsOf, readDeskOf, withinCost, type DeskCard, type ReadAsk } from './desk-read.ts';
import { claimDay, readMornings } from './desk-read-run.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const CHOICES = { header: 'Cache life', why: 'The cache work waits on it.', choices: [{ label: 'A day', line: 'Fresh prices, more reads.' }, { label: 'A week', line: 'Fewer reads, older prices.', pick: true, because: 'prices change weekly' }] };

/** Ada's hub with the read on for her, and a question grace asked her with two choices. */
const desk = world(
  async (t) => {
    const ada = await t.bearer('ada');
    const grace = await t.bearer('grace');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, grace.principal.userId]);
    const call = callOn(t);
    await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' });
    await call(grace.headers, 'POST', '/items/ADA-1/hold', { person: 'me' });
    await call(grace.headers, 'POST', '/items/ADA-1/move', { to: 'doing' });
    await call(grace.headers, 'POST', '/items/ADA-1/move', { ask: 'How long should the cache keep prices?', ...CHOICES });
    await setOrgSetting(t.ctx.db, ada.principal.orgId, 'sprout', { desk_read: { on: true, usd_max: 0.25 } });
    await t.ctx.db.query("insert into person_prefs (user_id, name, value) values ($1, 'sprout.desk-read', 'true'::jsonb)", [ada.principal.userId]);
    return { ada: ada.principal, adaHeaders: ada.headers };
  },
  { env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } },
);

const callOn = (t: { json: (path: string, init: RequestInit & { headers?: Record<string, string> }) => Promise<{ status: number; body: Record<string, unknown> }> }) => async (headers: Record<string, string>, method: string, path: string, body?: unknown) => {
  const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};

async function seeded() {
  const t = await desk();
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const stage = async () => {
    const m = (await (await t.app.request('/inbox?open=item%3AADA-1', { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    const at = (m.view as DeskModel).stage;
    return 'stage' in at ? at.stage : undefined;
  };
  return { t, ada: t.made.ada, adaHeaders: t.made.adaHeaders, call: callOn(t), stage };
}

/** A model that picks as told, and says what it was asked. */
function model(answer: (prompt: string) => string): { ask: ReadAsk; prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    ask: async (req) => {
      prompts.push(req.prompt);
      return { text: answer(req.prompt), model: 'claude-sonnet-5-5', usage: { input: 3000, output: 200, cacheRead: 0, cacheWrite: 0 } };
    },
  };
}

const card = (id: string, options: string[], text = 'x'.repeat(300)): DeskCard => ({ id, print: `p-${id}`, options, text });

describe("the Inbox's morning read", () => {
  test('keeps only a pick a card offers, word for word in any case, and one line of reason', () => {
    const cards = [card('a', ['A day', 'A week']), card('b', ['Approve', 'Send back'])];
    const text = `Here: {"cards": [{"card": 1, "pick": "a week", "reason": "Prices\\n change weekly."}, {"card": 2, "pick": "Merge it", "reason": "no such pick"}, {"card": 9, "pick": "A day", "reason": "no such card"}]}`;
    expect(readsOf(text, cards)).toEqual([{ row: 'a', print: 'p-a', pick: 'A week', reason: 'Prices change weekly.' }]);
    expect(readsOf('no JSON at all', cards)).toEqual([]);
  });

  test('takes cards from the top only while the read stays within what it may cost', async () => {
    const t = await bare();
    const cards = Array.from({ length: 10 }, (_, i) => card(String(i), ['Yes', 'No'], 'y'.repeat(30_000)));
    const some = withinCost(t.ctx, 'claude-sonnet-5-5', cards, 0.1);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(10);
    expect(some.map((c) => c.id)).toEqual(cards.slice(0, some.length).map((c) => c.id));
    expect(withinCost(t.ctx, 'claude-sonnet-5-5', cards, 0.0001)).toEqual([]);
  });

  test("reads the person's cards in one call, keeps the pick on the card, presses nothing, and meters the call to them", async () => {
    const w = await seeded();
    const m = model(() => '{"cards": [{"card": 1, "pick": "A week", "reason": "Prices change weekly, so a week keeps reads low and prices true."}]}');
    expect(await claimDay(w.t.ctx, w.ada.orgId, w.ada.userId, '2026-12-09')).toBe(true);
    const r = await readDeskOf(w.t.ctx, w.ada, '2026-12-09', { ask: m.ask, model: 'claude-sonnet-5-5' });
    expect(r).toMatchObject({ outcome: 'read', cards: 1, picks: 1 });
    expect(m.prompts).toHaveLength(1);
    expect(m.prompts[0]).toContain('How long should the cache keep prices?');
    expect(m.prompts[0]).toContain("- A week: Fewer reads, older prices. (the asker's pick, because prices change weekly)");
    // The card shows the pick as Sprout's; the question still waits on Ada.
    expect((await w.stage())?.sprout).toMatchObject({ pick: 'A week', reason: 'Prices change weekly, so a week keeps reads low and prices true.' });
    expect((await findItem(w.t.ctx, w.ada, 'ADA-1')).item.questions).toHaveLength(1);
    const metered = await w.t.ctx.db.query<{ ask: string; user_id: string; cost_usd: string }>('select ask, user_id, cost_usd from ai_asks');
    expect(metered).toEqual([{ ask: 'desk', user_id: w.ada.userId, cost_usd: expect.any(String) }]);
    expect(Number(metered[0]!.cost_usd)).toBeGreaterThan(0);
  });

  test('a card that changed since the read drops the pick, and the read shows nothing once the admin turns it off', async () => {
    const w = await seeded();
    await claimDay(w.t.ctx, w.ada.orgId, w.ada.userId, '2026-12-09');
    await readDeskOf(w.t.ctx, w.ada, '2026-12-09', { ask: model(() => '{"cards": [{"card": 1, "pick": "A day", "reason": "Fresh prices matter more."}]}').ask, model: 'claude-sonnet-5-5' });
    expect((await w.stage())?.sprout).toMatchObject({ pick: 'A day' });
    await w.call(w.adaHeaders, 'PUT', '/items', { item: 'ADA-1', title: 'Cache the prices for the till' });
    expect((await w.stage())?.sprout).toEqual({ changed: true, at: expect.any(String) });
    await setOrgSetting(w.t.ctx.db, w.ada.orgId, 'sprout', { desk_read: { on: false, usd_max: 0.25 } });
    expect((await w.stage())?.sprout).toBeUndefined();
  });

  test("reads each Inbox once on the person's own morning, never before it, and never where the admin left the read off", async () => {
    const w = await seeded();
    const m = model(() => '{"cards": []}');
    // Ada reads times in UTC, so her morning is the instant's own clock.
    await w.t.ctx.db.query("insert into person_prefs (user_id, name, value) values ($1, 'time.zone', '\"UTC\"'::jsonb)", [w.ada.userId]);
    const at = (clock: string) => new Date(`2026-12-09T${clock}:00Z`);
    expect(await readMornings(w.t.ctx, m.ask, at('05:30'))).toBe(0);
    expect(await readMornings(w.t.ctx, m.ask, at('07:00'))).toBe(1);
    expect(await readMornings(w.t.ctx, m.ask, at('09:00'))).toBe(0);
    expect(m.prompts).toHaveLength(1);
    const row = await w.t.ctx.db.query<{ outcome: string; day: string }>("select outcome, to_char(day, 'YYYY-MM-DD') as day from sprout_desk_reads");
    expect(row).toEqual([{ outcome: 'read', day: '2026-12-09' }]);
    // Where the admin leaves the read off, no Inbox is read.
    await setOrgSetting(w.t.ctx.db, w.ada.orgId, 'sprout', { desk_read: { on: false, usd_max: 0.25 } });
    expect(await readMornings(w.t.ctx, m.ask, new Date('2026-12-10T09:00:00Z'))).toBe(0);
    expect(m.prompts).toHaveLength(1);
  });
});
