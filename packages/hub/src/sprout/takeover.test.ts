import { describe, expect, test } from 'bun:test';
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { ConversationEvent } from './contract.ts';
import type { Spent } from './meter.ts';
import { ended, kinds, rig, type Copy } from './run-rig.ts';
import { append, enqueue, ownConversation, resumeTurn } from './store.ts';
import { TOO_MANY_MOVES } from './takeover.ts';
import { answer, blockStart, done, failed, messageStart, TEST_SESSION, textDelta, toolResult, until } from './testing.ts';

const SPENT: Spent = { steps: 3, calls: 2, costUsd: 0.25, tokens: { input: 100, output: 40, cacheRead: 10, cacheWrite: 5 }, ms: 4000 };
const texts = (es: readonly ConversationEvent[]): unknown[] => es.flatMap((e) => (e.kind === 'text' ? [[e.block, e.delta]] : []));
const received = (c: Copy, n: number): Promise<number> =>
  until(
    async () => c.claude.received.length,
    (got) => got === n,
  );

describe('a turn that outlives its engine copy', () => {
  test('a copy told to stop hands its running turn over, and the next copy goes on with it: one turn, its parts numbered on, its limits and its cost counted across both', async () => {
    const r = await rig([
      async ({ say, stopped }) => {
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Reading. '));
        say(answer('m1', 100, 20, { id: 'c1', name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/orders'] } }));
        await stopped;
        say(toolResult('c1', 'interrupted', true));
        say(failed(0.02, ['interrupted']));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'tool.started'));
    await r.run.handOver();
    const es = await r.events();
    const turn = es.find((e) => e['kind'] === 'turn.started')?.['turn'];
    expect(kinds(es)).toEqual(['queued', 'sent', 'titled', 'turn.started', 'state', 'text', 'tool.started', 'tool.ended', 'turn.moved']);
    expect(es.at(-1)).toEqual({ kind: 'turn.moved', turn, why: 'stopping' });
    expect([r.claude.closes, r.doors.closed, r.closed]).toEqual([1, 1, [r.row.id]]);
    const left = await r.message();
    expect(left).toMatchObject({ state: 'taken', turn, handed: true, spent: { steps: 1, calls: 1, tokens: { input: 100, output: 20 } } });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('working');

    // The next copy. The turn may take two steps, and took one on the first.
    let refused: PermissionResult | null | undefined;
    const b = await r.takenBy(
      'b',
      [
        async ({ say, ask }) => {
          say(messageStart());
          say(blockStart(0, 'text'));
          say(textDelta(0, 'Done.'));
          say(answer('m2', 50, 10));
          say(answer('m3', 50, 10));
          refused = await ask('mcp__vantage__vantage_read', 'c2', {});
          say(done(0.03, 50, 10));
        },
      ],
      { budget: { steps: 2, usd: 2, from: 'cost' } },
    );
    await b.run.pump();
    const all = await r.until(ended(1));
    expect(b.claude.starts[0]).toMatchObject({ resume: TEST_SESSION });
    expect(b.claude.received).toEqual([expect.stringContaining('Go on from where you stopped')]);
    expect(all.filter((e) => e.kind === 'turn.started' || e.kind === 'sent').length).toBe(2);
    expect(texts(all)).toEqual([
      [0, 'Reading. '],
      [1, 'Done.'],
    ]);
    expect(refused).toMatchObject({ behavior: 'deny' });
    const end = all.find((e) => e.kind === 'turn.ended');
    expect(end).toMatchObject({ turn, outcome: 'done', limit: 'steps', tokens: { input: 150, output: 30 } });
    expect(end?.kind === 'turn.ended' ? end.costUsd : 0).toBeCloseTo(left.spent!.costUsd + 0.03, 6);
    expect(await r.message()).toMatchObject({ state: 'done', moves: 1 });
    const kept = await r.ctx.db.query<{ cost_usd: string | number }>('select cost_usd from sprout_turns where conversation_id = $1', [r.row.id]);
    expect(kept.map((k) => Number(k.cost_usd))).toEqual([expect.closeTo(left.spent!.costUsd + 0.03, 6)]);
    await b.run.close();
    await r.ctx.db.close();
  });

  test('a turn whose copy died begins again on the next copy: its open call is closed, the conversation says so, and Sprout reads the message again with what it had done', async () => {
    const r = await rig([
      async ({ say }) => {
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Half an ans'));
        say(answer('m1', 100, 20, { id: 'c1', name: 'mcp__vantage__vantage_patch', input: { address: 'shop/orders' } }));
        // The copy dies here: nothing more comes from it.
        await new Promise(() => undefined);
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Fix the orders page', { page: { href: '/w/shop', title: 'Shop' } });
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'tool.started'));
    const spent = await until(
      async () => (await r.message()).spent,
      (s) => s !== null,
    );
    const b = await r.takenBy('b', [
      async ({ say }) => {
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Whole answer.'));
        say(done(0.01));
      },
    ]);
    await b.run.pump();
    const all = await r.until(ended(1));
    const es = await r.events();
    expect(kinds(es).slice(kinds(es).indexOf('tool.started'))).toEqual(['tool.started', 'tool.ended', 'turn.moved', 'state', 'text', 'turn.ended', 'state']);
    expect(es.find((e) => e['kind'] === 'tool.ended')).toMatchObject({ call: 'c1', error: true, output: 'The hub restarted before this call came back.' });
    expect(es.find((e) => e['kind'] === 'turn.moved')).toMatchObject({ why: 'lost' });
    const read = b.claude.received[0] ?? '';
    expect(read.startsWith('[On the page "Shop" (/w/shop)]')).toBe(true);
    expect(read).toContain('Answer the message again from its start');
    expect(read).toContain('- mcp__vantage__vantage_patch {"address":"shop/orders"} (no result came back: it may or may not have run)');
    expect(read.endsWith('Fix the orders page')).toBe(true);
    expect(texts(all)).toEqual([
      [0, 'Half an ans'],
      [1, 'Whole answer.'],
    ]);
    // What the copy that died had spent is counted with the rest.
    const end = all.find((e) => e.kind === 'turn.ended');
    expect(end).toMatchObject({ outcome: 'done', tokens: { input: 110, output: 25 } });
    expect(end?.kind === 'turn.ended' ? end.costUsd : 0).toBeCloseTo((spent?.costUsd ?? 0) + 0.01, 6);
    expect(await r.message()).toMatchObject({ state: 'done', moves: 1 });
    await b.run.close();
    await r.ctx.db.close();
  });

  test('a copy that lost the conversation writes nothing more, runs no tool for it, and lets its session go', async () => {
    let wake = (): void => undefined;
    const woke = new Promise<void>((resolve) => (wake = resolve));
    let asked: PermissionResult | null | undefined;
    const r = await rig([
      async ({ say, ask }) => {
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Before. '));
        say(answer('m1', 100, 20, { id: 'c1', name: 'mcp__vantage__vantage_read', input: {} }));
        await woke;
        say(toolResult('c1', 'late', false));
        await Bun.sleep(30);
        asked = await ask('mcp__vantage__vantage_patch', 'c2', {});
        say(done(0.01));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'tool.started'));
    // Another copy has the conversation now. This one has not heard.
    await r.ctx.db.query("update sprout_conversations set runner = 'b' where id = $1", [r.row.id]);
    const before = await r.events();
    wake();
    await until(
      async () => asked,
      (a) => a !== undefined,
    );
    expect(asked).toEqual({ behavior: 'deny', message: 'Another copy of the hub runs this conversation now.' });
    await Bun.sleep(50);
    expect(await r.events()).toEqual(before);
    expect([r.claude.closes, r.doors.closed, r.closed]).toEqual([1, 1, [r.row.id]]);
    expect(await r.message()).toMatchObject({ state: 'taken' });
    expect(await r.ctx.db.query('select id from sprout_turns where conversation_id = $1', [r.row.id])).toEqual([]);
    await r.ctx.db.close();
  });

  test('a turn that moved more times than a turn may ends as failed, with what it had spent', async () => {
    const r = await rig([]);
    const id = await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.ctx.db.query("update sprout_queue set state = 'taken', turn = 'trn_old', moves = 2, spent = $2 where id = $1", [id, JSON.stringify(SPENT)]);
    await append(r.ctx.db, r.row.id, [
      { kind: 'sent', id, text: 'Go' },
      { kind: 'turn.started', turn: 'trn_old', model: '' },
      { kind: 'state', state: 'working' },
    ]);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ turn: 'trn_old', outcome: 'failed', error: TOO_MANY_MOVES, costUsd: SPENT.costUsd, tokens: SPENT.tokens });
    expect(r.claude.starts).toEqual([]);
    expect(await r.message()).toMatchObject({ state: 'done', moves: 3 });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('failed');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('Resume goes on with a turn the hub cut short: once, in a new turn told what the cut one had done', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    const id = await enqueue(r.ctx.db, r.row.id, 'Fix the orders page', { page: { href: '/w/shop', title: 'Shop' } });
    await r.ctx.db.query("update sprout_queue set state = 'taken', turn = 'trn_old', moves = 2 where id = $1", [id]);
    await append(r.ctx.db, r.row.id, [
      { kind: 'sent', id, text: 'Fix the orders page' },
      { kind: 'turn.started', turn: 'trn_old', model: '' },
      { kind: 'tool.started', turn: 'trn_old', call: 'c1', name: 'mcp__vantage__vantage_patch', input: { address: 'shop/orders' } },
      { kind: 'state', state: 'working' },
    ]);
    // A turn still at work, or one that ended by itself, has nothing to resume.
    expect(await resumeTurn(r.ctx.db, r.row.id)).toBeUndefined();
    await r.run.pump();
    expect((await r.until(ended(1))).find((e) => e.kind === 'turn.ended')).toMatchObject({ turn: 'trn_old', outcome: 'failed', resumable: true });

    const again = await resumeTurn(r.ctx.db, r.row.id);
    expect(again).toBeString();
    // A second press while the first is on its way resumes nothing more.
    expect(await resumeTurn(r.ctx.db, r.row.id)).toBeUndefined();
    await r.run.pump();
    const es = await r.until(ended(2));
    const resumed = es.filter((e) => e.kind === 'sent' || e.kind === 'queued').at(-1);
    expect(resumed).toMatchObject({ kind: 'sent', id: again, text: 'Fix the orders page', page: { href: '/w/shop', title: 'Shop' }, resumes: 'trn_old' });
    expect(es.filter((e) => e.kind === 'queued').map((e) => e.kind === 'queued' && e.id)).toEqual([id]);
    expect(r.claude.received[0]).toContain('Answer the message again from its start');
    expect(r.claude.received[0]).toContain('- mcp__vantage__vantage_patch {"address":"shop/orders"}');
    expect(es.findLast((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done' });
    expect(await resumeTurn(r.ctx.db, r.row.id)).toBeUndefined();
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn that ends by itself while its copy stops is ended, not handed over, and the session goes', async () => {
    const r = await rig([
      async ({ say, stopped }) => {
        await stopped;
        say(done(0.01));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await received(r, 1);
    await r.run.handOver();
    const es = await r.events();
    expect(kinds(es)).not.toContain('turn.moved');
    expect(es.find((e) => e['kind'] === 'turn.ended')).toMatchObject({ outcome: 'done' });
    expect([r.claude.closes, r.closed]).toEqual([1, [r.row.id]]);
    expect(await r.message()).toMatchObject({ state: 'done' });
    await r.ctx.db.close();
  });

  test('a turn Claude Code does not end in time is let go as it stands, for the next copy to begin again', async () => {
    const r = await rig([() => new Promise(() => undefined)], { handMs: 30 });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await received(r, 1);
    await r.run.handOver();
    expect(kinds(await r.events())).toEqual(['queued', 'sent', 'titled', 'turn.started', 'state']);
    expect(await r.message()).toMatchObject({ state: 'taken', handed: false });
    expect([r.claude.closes, r.closed]).toEqual([1, [r.row.id]]);
    await r.ctx.db.close();
  });

  test('a session at rest on a copy that stops is let go at once', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until(ended(1));
    await r.run.handOver();
    expect([r.claude.closes, r.closed]).toEqual([1, [r.row.id]]);
    expect(await r.run.pump()).toBe(false);
    await r.ctx.db.close();
  });
});
