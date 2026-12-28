/** A record keeps what its person decided apart from what its writing agent worked out (VAN-0015). */
import { describe, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { blankDatabase } from '../db/test-server.ts';
import { migrate, MIGRATIONS_DIR, readMigrations } from '../db/migrate.ts';
import type { HttpError } from '../http.ts';
import { silentLogger } from '../log.ts';
import { parseRecordText, recordText } from '../text/record-text.ts';
import { patch, write } from '../text/change.ts';
import { find } from '../tracking/read.ts';
import { SHAPED, TEAM as AGENTIC } from '../tracking/footing-kit.ts';
import { link, move, put } from '../tracking/write.ts';
import { figuresOf, unbacked } from './parts.ts';
import { decisionHistory, readDecision } from './read.ts';
import { grant, RECORD, workspaceOf } from './test-kit.ts';
import type { Decision } from './types.ts';
import { world } from '../testing.ts';
import { createDecision, updateDecision } from './write.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A registry, its author and one more, and an agent of each: seeded once, and every test starts from it. */
const shop = world(async (t) => {
  const me = await t.bearer('author');
  const ws = await workspaceOf(t, me.headers);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers: me.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
  const bob = await t.bearer('bob');
  await grant(t, ws.id, bob.principal.userId, 'author');
  const agentOf = async (who: { principal: Principal }): Promise<Principal> => {
    const a = await createAgent(t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    return { ...who.principal, agent: { id: a.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
  };
  return { me, ws, bob, agent: await agentOf(me), bobAgent: await agentOf(bob) };
});

async function hub() {
  const t = await shop();
  /** A record its person wrote with their own hand. */
  const create = (extra: Partial<Parameters<typeof createDecision>[3]> = {}): Promise<Decision> => createDecision(t.ctx, t.made.me.principal, 'SHOP', { ...RECORD, ...extra });
  return { t, ...t.made, create };
}

describe('the figures a text states', () => {
  test('a number counts in digits or in words, and the word default; a name, a day, a list marker, and a point of a record do not', () => {
    expect([...figuresOf('1. Cache prices for 30 days, in six regions. See SHOP-2001 point 4, decided 2026-11-01, at p95 on v2.')].sort()).toEqual(['30', '6']);
    expect([...figuresOf('The default is off. Keep 1,000 rows and 2.5 s.')].sort()).toEqual(['1000', '2.5', 'default']);
    expect([...figuresOf('One writer, and a second reader.')]).toEqual([]);
  });

  test('a figure is backed when the words say it either way, and one already in the old text is not asked for again', () => {
    expect(unbacked('Cache for 30 days in 6 regions.', ['keep them thirty days', 'six regions is fine'])).toEqual([]);
    expect(unbacked('Keep 1 copy for 30 days.', ['one copy'])).toEqual(['30']);
    expect(unbacked('Keep 1 copy for 30 days.', [], 'Keep 1 copy for 30 days, always.')).toEqual([]);
  });
});

describe('the text form', () => {
  test('a record reads and writes its Design and what its person said, whole or by its fields, and one with neither reads as it always did', async () => {
    const s = await hub();
    const plain = await s.create();
    expect(recordText(plain)).not.toContain('## Design');
    expect(recordText(plain)).not.toContain('said:');
    const d = await s.create({ decision: 'Prices are cached.', design: 'Cache them for 30 days in Redis.', said: ['cache the prices'] });
    const text = recordText(d);
    expect(text).toContain('said:\n  - cache the prices\n');
    expect(text).toContain('## Decision\n\nPrices are cached.\n\n## Design\n\nCache them for 30 days in Redis.\n\n## Consequences');
    const back = parseRecordText(text);
    expect(back.design).toBe('Cache them for 30 days in Redis.');
    expect(back.said).toEqual(['cache the prices']);
    expect(back.decision).toBe('Prices are cached.');
    // A new record written whole, as an agent writes one, keeps the parts apart.
    const whole = `---\ntitle: Stock is cached\nstatus: accepted\ncategory: 2\ndecided: 2026-11-02\ndeciders: [avery@example.com]\nsaid: ["cache stock, an hour is fine"]\n---\n\n## Context\n\nStock reads are slow.\n\n## Decision\n\nStock is cached for an hour.\n\n## Design\n\nOne key per shelf, 16 shards.\n\n## Consequences\n\nStock can be an hour old.\n`;
    expect((await write(s.t.ctx, s.agent, [{ address: 'SHOP', text: whole }], undefined, { surface: 'mcp' }))[0]?.status).toBe('created');
    const made = (await s.t.ctx.db.query<{ decision: string; design: string; said: string[] }>("select decision, design, said from decisions where title = 'Stock is cached'"))[0]!;
    expect(made).toEqual({ decision: 'Stock is cached for an hour.', design: 'One key per shelf, 16 shards.', said: ['cache stock, an hour is fine'] });
  });

  test("a person's words leak to nobody who did not decide the record, in its text, its history, or a write, and its decider still reads them (VAN-0030)", async () => {
    const s = await hub();
    const email = (await s.t.ctx.db.query<{ email: string }>('select lower(email) as email from users where id = $1', [s.me.principal.userId]))[0]!.email;
    const d = await s.create({ deciders: [email], decision: 'Prices are cached.', said: ['meh, just cache the prices lol'] });
    await s.t.ctx.db.query('update decisions set words = $2 where id = $1', [d.id, JSON.stringify(['Cache the prices.'])]);
    const theirs = await readDecision(s.t.ctx, s.bob.principal, d.ref);
    expect(theirs.said).toEqual([]);
    expect(recordText(theirs)).toContain('words:\n  - Cache the prices.\n');
    expect(JSON.stringify(await decisionHistory(s.t.ctx, s.bob.principal, d.ref))).not.toContain('lol');
    // Bob changes the record as he reads it: the words he cannot see stay.
    expect((await patch(s.t.ctx, s.bob.principal, [{ address: d.ref, old: 'Two apps wrote to the orders store.', new: 'Two apps wrote to the orders store, and drifted.' }], { surface: 'mcp' }))[0]).toMatchObject({ status: 'saved' });
    expect((await readDecision(s.t.ctx, s.me.principal, d.ref)).said).toEqual(['meh, just cache the prices lol']);
    expect((await readDecision(s.t.ctx, s.bob.principal, d.ref)).said).toEqual([]);
    // An agent may not copy them into what every reader sees; what a person wrote themselves, and text it held before, stand.
    const said = ['honestly the store is slow at lunch so just cache the prices'];
    const copied = await refusal(createDecision(s.t.ctx, s.agent, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Cache the prices: the store is slow at lunch so just cache them.', said }));
    expect(copied.message).toContain("copies its person's words into what every reader sees");
    const own = await s.create({ decision: 'The store is slow at lunch so just cache the prices.', said });
    expect((await updateDecision(s.t.ctx, s.agent, own.ref, { context: 'Lunch traffic doubles the reads.' })).context).toBe('Lunch traffic doubles the reads.');
    expect((await refusal(updateDecision(s.t.ctx, s.agent, own.ref, { design: 'Honestly the store is slow at lunch so a cache helps.' }))).status).toBe(400);
  });
});

describe("an agent's Decision", () => {
  test('is refused in force with no words of its person, and with a figure those words do not state; with them it stands', async () => {
    const s = await hub();
    const bare = await refusal(createDecision(s.t.ctx, s.agent, 'SHOP', { ...RECORD, status: 'accepted' }));
    expect(bare.status).toBe(400);
    expect(bare.message).toContain('would bind with no words of its person behind it (VAN-0015)');
    expect(bare.message).toContain('## Design');
    const figure = await refusal(createDecision(s.t.ctx, s.agent, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Prices are cached for 30 days by default.', said: ['cache the prices'] }));
    expect(figure.message).toContain("Decision states 30, a default, and none of its person's words in said: does");
    const ok = await createDecision(s.t.ctx, s.agent, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Prices are cached for 30 days.', design: 'A Redis key per price, 12 shards.', said: ['cache the prices, thirty days is plenty'] });
    expect(ok.status).toBe('accepted');
    expect(ok.said).toEqual(['cache the prices, thirty days is plenty']);
    // Its person writes their own Decision with no said, and a proposed record waits for them to read it.
    expect((await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Keep 90 days of orders.' })).status).toBe('accepted');
    const proposed = await createDecision(s.t.ctx, s.agent, 'SHOP', { ...RECORD, status: 'proposed', decision: 'Keep 90 days of orders.' });
    expect(proposed.status).toBe('proposed');
    // Accepting it as the agent is the same act: the Decision needs its person's words first.
    expect((await refusal(updateDecision(s.t.ctx, s.agent, proposed.ref, { status: 'accepted' }))).message).toContain('or have its person accept it on its page');
    expect((await updateDecision(s.t.ctx, s.agent, proposed.ref, { status: 'accepted', said: ['ninety days of orders, no more'] })).status).toBe('accepted');
  });

  test('a Decision its person wrote with their own hand is their words: their agent brings it into force as it stands, and owes the words once it rewrites them', async () => {
    const s = await hub();
    const hand = await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, status: 'proposed', decision: 'Keep 90 days of orders.' });
    expect((await updateDecision(s.t.ctx, s.agent, hand.ref, { status: 'accepted' })).status).toBe('accepted');
    const reworded = await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, title: 'Refunds are kept', status: 'proposed', decision: 'Keep refunds.' });
    expect((await updateDecision(s.t.ctx, s.agent, reworded.ref, { decision: 'Keep refunds for 7 years.' })).status).toBe('proposed');
    expect((await refusal(updateDecision(s.t.ctx, s.agent, reworded.ref, { status: 'accepted' }))).message).toContain('would bind with no words');
    // Its person puts their own words back, and the agent brings those into force.
    await updateDecision(s.t.ctx, s.me.principal, reworded.ref, { decision: 'Keep refunds for 7 years, as the law asks.' });
    expect((await updateDecision(s.t.ctx, s.agent, reworded.ref, { status: 'accepted' })).status).toBe('accepted');
  });

  test('a change to one in force brings the words for what it adds', async () => {
    const s = await hub();
    const d = await s.create({ decision: 'Prices are cached for 30 days.' });
    expect((await refusal(updateDecision(s.t.ctx, s.agent, d.ref, { decision: 'Prices are cached for 30 days, in 4 regions.' }))).message).toContain('would bind with no words');
    expect((await refusal(updateDecision(s.t.ctx, s.agent, d.ref, { decision: 'Prices are cached for 30 days, in 4 regions.', said: ['add the regions'] }))).message).toContain('Decision states 4,');
    const ok = await updateDecision(s.t.ctx, s.agent, d.ref, { decision: 'Prices are cached for 30 days, in 4 regions.', said: ['all four regions'] });
    expect(ok.decision).toContain('4 regions');
    // A wording fix adds no figure, so it needs no new words; one that slips a figure in does.
    expect((await updateDecision(s.t.ctx, s.agent, d.ref, { decision: 'Prices are cached for 30 days, in all 4 regions.', minor: true })).decision).toContain('all 4');
    expect((await refusal(updateDecision(s.t.ctx, s.agent, d.ref, { decision: 'Prices are cached for 45 days, in all 4 regions.', minor: true }))).message).toContain('Decision states 45,');
    // An amendment in force, carried into the record it changed, backs the change; a figure neither states, or a record never in force, does not (VAN-0015).
    const e = await s.create({ title: 'Stock is cached', decision: 'Stock is cached for 30 days.' });
    const amend = await s.create({ title: 'Stock lives in 6 regions', decision: 'Stock is cached in 6 regions.' });
    const draft = await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, title: 'Stock lives in 9 regions', status: 'proposed', decision: 'Stock is cached in 9 regions.' });
    expect((await refusal(updateDecision(s.t.ctx, s.agent, e.ref, { decision: 'Stock is cached for 30 days, in 6 regions.', carries: [draft.ref] }))).message).toContain('which is proposed');
    expect((await refusal(updateDecision(s.t.ctx, s.agent, e.ref, { decision: 'Stock is cached for 30 days, in 7 regions.', carries: [amend.ref] }))).message).toContain('Decision states 7,');
    expect((await updateDecision(s.t.ctx, s.agent, e.ref, { decision: 'Stock is cached for 30 days, in 6 regions.', carries: [amend.ref] })).decision).toContain('6 regions');
  });

  test('a position line states no figure its Decision does not', async () => {
    const s = await hub();
    const line = (text: string) => ({ line: text, binding: 'must', binds: ['systems'] });
    expect((await refusal(createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Prices are cached.', design: 'For 30 days.', position: line('Prices are cached for 30 days') }))).message).toContain('position line states 30, and its Decision does not');
    const d = await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, status: 'accepted', decision: 'Prices are cached for 30 days.', position: line('Prices are cached for 30 days') });
    expect(d.position?.line).toBe('Prices are cached for 30 days');
    expect((await refusal(updateDecision(s.t.ctx, s.me.principal, d.ref, { position: line('Prices are cached for 45 days') }))).message).toContain('position line states 45');
  });
});

describe('a Design', () => {
  test('an agent that does not rule the record changes it with a reason and no ruling, and the history shows it', async () => {
    const s = await hub();
    const d = await s.create({ decision: 'Prices are cached.', design: 'A Redis key per price.' });
    expect((await refusal(updateDecision(s.t.ctx, s.bobAgent, d.ref, { design: 'One hash for every price.' }))).message).toContain("Design changes with a reason");
    const next = await updateDecision(s.t.ctx, s.bobAgent, d.ref, { design: 'One hash for every price.', message: 'One read loads a whole page of prices.' });
    expect(next.design).toBe('One hash for every price.');
    expect(next.revision).toBeNull();
    expect(next.status).toBe('accepted');
    const history = await decisionHistory(s.t.ctx, s.me.principal, d.ref);
    expect(history.map((h) => h.message)).toContain('Design changed: One read loads a whole page of prices.');
    // The same agent changing the Decision still needs its rulers: that write waits as a revision.
    const waits = await updateDecision(s.t.ctx, s.bobAgent, d.ref, { decision: 'Prices are never cached.', message: 'Prices change too often.' });
    expect(waits.decision).toBe('Prices are cached.');
    expect(waits.revision?.fields).toEqual(['decision']);
    // A patch of the text is the same write: it changes the Design and leaves the Decision.
    const r = await patch(s.t.ctx, s.bobAgent, [{ address: d.ref, old: 'One hash for every price.', new: 'One hash for each page of prices.' }], { message: 'A page is what a screen reads.', surface: 'mcp' });
    expect(r[0]?.status).toBe('saved');
    expect(await readDecision(s.t.ctx, s.me.principal, d.ref)).toMatchObject({ design: 'One hash for each page of prices.', decision: 'Prices are cached.' });
  });

  test('nobody has run it until an item that follows it is done, no agent accepts a record that builds on it, and a change to it leaves approved work fresh', async () => {
    const s = await hub();
    const p = s.me.principal;
    const base = await s.create({ title: 'Prices are cached', decision: 'Prices are cached.', design: 'A Redis key per price.' });
    expect(base.unproven).toBe('nobody has run its Design: no work follows it yet');
    expect(recordText(base)).toContain('unproven: "nobody has run its Design: no work follows it yet"');
    // A record with no Design has nothing to prove.
    expect((await s.create()).unproven).toBeNull();
    const leaning = { ...RECORD, title: 'Stock is cached the same way', status: 'accepted' as const, decision: 'Stock is cached.', said: ['cache stock too'], related: [base.ref] };
    const refused = await refusal(createDecision(s.t.ctx, s.agent, 'SHOP', leaning));
    expect(refused.status).toBe(400);
    expect(refused.message).toContain(`leans on ${base.ref}, and nobody has run ${base.ref}'s Design: no work follows it yet`);
    expect(refused.message).toContain(`builds: { ${base.ref}: decision }`);
    // One that only cites it in its words leans on it too.
    expect((await refusal(createDecision(s.t.ctx, s.agent, 'SHOP', { ...leaning, related: [], context: `It follows ${base.ref}.` }))).message).toContain(`leans on ${base.ref}`);
    // Proposed, it waits; and one that builds on the Decision alone says so.
    expect((await createDecision(s.t.ctx, s.agent, 'SHOP', { ...leaning, status: 'proposed' })).status).toBe('proposed');
    const alone = await createDecision(s.t.ctx, s.agent, 'SHOP', { ...leaning, builds: { [base.ref]: 'decision' } });
    expect((await decisionHistory(s.t.ctx, p, alone.ref)).map((h) => h.message).join('\n')).toContain(`builds on the Decision alone of ${base.ref}`);
    // Work that follows the Design, once done, proves it.
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
    const item = await put(s.t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', delegate: true, labels: { size: 'small' }, body: SHAPED }, 'p1');
    await link(s.t.ctx, p, item.key, { rel: 'decision', target: base.ref }, 'l1');
    expect((await readDecision(s.t.ctx, p, base.ref)).unproven).toBe('nobody has run its Design: the one item that follows it is not done');
    // Approved work rests on the Decision alone: a change to the Design leaves it fresh.
    await move(s.t.ctx, p, item.key, { to: 'shaping' }, 'm1');
    await move(s.t.ctx, p, item.key, { to: 'ready' }, 'm2');
    await updateDecision(s.t.ctx, s.bobAgent, base.ref, { design: 'One hash for every price.', message: 'One read loads a page.' });
    expect((await find(s.t.ctx, p, { kinds: ['TW'], fact: 'stale' })).rows).toEqual([]);
    await s.t.ctx.db.query("update item_rows set class = 'done' where key = $1", [item.key]);
    expect((await readDecision(s.t.ctx, p, base.ref)).unproven).toBeNull();
    expect((await createDecision(s.t.ctx, s.agent, 'SHOP', { ...leaning, title: 'Stock is cached like prices' })).status).toBe('accepted');
  });
});

test('the migration moves a Design kept inside a Decision to its own part, and the work that rests on the record stays fresh', async () => {
  const before = mkdtempSync(join(tmpdir(), 'vantage-migrate-'));
  for (const m of readMigrations().filter((x) => x.name < '0209_record_design')) copyFileSync(join(MIGRATIONS_DIR, m.name), join(before, m.name));
  const db = await blankDatabase();
  await migrate(db, silentLogger, before);
  await db.query("insert into orgs (id, name, slug) values ('o', 'Acme', 'acme')");
  await db.query("insert into workspaces (id, org_id, kind, name, slug) values ('w', 'o', 'team', 'Shop', 'shop')");
  await db.query(`insert into decision_registries (id, org_id, workspace_id, prefix, name, categories) values ('r', 'o', 'w', 'SHOP', 'Shop', '[{"digit": 2, "name": "Security"}]')`);
  const row = (id: string, number: number, decision: string) =>
    db.query("insert into decisions (id, org_id, registry_id, number, category, title, status, updated_on, context, decision, consequences, substance) values ($1, 'o', 'r', $2, 2, 'T', 'accepted', '2026-11-01', 'Why.', $3, 'So.', decision_substance('T', 'accepted', $3, 'So.', null, null))", [id, number, decision]);
  await row('a', 2001, 'Prices are cached.\n\n## Design\n\nA Redis key per price.\n\n### Shards\n\nTwelve.');
  await row('b', 2002, 'Orders go through one API.');
  const pin = async (id: string) => (await db.query<{ substance: string }>('select substance from decisions where id = $1', [id]))[0]!.substance;
  const was = { a: await pin('a'), b: await pin('b') };
  await db.query("insert into decision_revisions (id, org_id, decision_id, snapshot, message, surface, substance) values ('v1', 'o', 'a', '{}', 'created', 'api', $1)", [was.a]);
  await migrate(db, silentLogger);
  const got = await db.query<{ id: string; decision: string; design: string; said: unknown; substance: string }>('select id, decision, design, said, substance from decisions order by id');
  expect(got[0]).toMatchObject({ id: 'a', decision: 'Prices are cached.', design: 'A Redis key per price.\n\n### Shards\n\nTwelve.', said: [] });
  expect(got[1]).toMatchObject({ id: 'b', decision: 'Orders go through one API.', design: '', substance: was.b });
  // What the record decides is its Decision alone now, and the revision that pinned the old text moved with it.
  const now = (await db.query<{ v: string }>("select decision_substance('T', 'accepted', 'Prices are cached.', 'So.', null, null) as v"))[0]!.v;
  expect(got[0]!.substance).toBe(now);
  expect(now).not.toBe(was.a);
  expect((await db.query<{ substance: string }>("select substance from decision_revisions where id = 'v1'"))[0]!.substance).toBe(now);
  await db.close();
});
