import { afterEach, describe, expect, test } from 'bun:test';
import { ASKS } from '@vantage/host';
import type { Principal } from '../auth/principal.ts';
import { RECORD, seeded } from '../decisions/test-kit.ts';
import { createDecision, updateDecision } from '../decisions/write.ts';
import { write } from '../text/change.ts';
import { ANA, MACHINE, hostBench } from './hosted-bench.ts';
import { noteMade, takeMade } from './made.ts';
import { SPROUT_AGENT } from './principal.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

describe('what Sprout wrote, as the hub notes it (VAN-5042 point 11)', () => {
  test('each store notes what Sprout made or saved in its conversation, whatever carried the write; any other caller notes nothing', async () => {
    const s = await seeded();
    const db = s.t.ctx.db;
    const conversation = `cnv_made_${crypto.randomUUID()}`;
    await db.query("insert into sprout_conversation_rows (id, org_id, user_id, seq, host) values ($1, $2, $3, 0, 'sandbox')", [conversation, s.me.principal.orgId, s.me.principal.userId]);
    const sprout: Principal = { ...s.me.principal, surface: 'mcp', agent: SPROUT_AGENT, conversation };
    // The decisions API answers a record of its own shape, and the hub's tools a line: both reach the record's store.
    const d = await createDecision(s.t.ctx, sprout, 'SHOP', { ...RECORD, status: 'proposed' });
    await updateDecision(s.t.ctx, sprout, d.ref, { title: 'Orders go through the Shop API alone' });
    await write(s.t.ctx, sprout, [{ address: `${s.ws.slug}/made-notes`, text: 'title: Made notes\nviews: []\n' }], undefined, { surface: 'mcp' });
    await createDecision(s.t.ctx, s.me.principal, 'SHOP', { ...RECORD, title: 'Stock counts close each night' });
    const made = await takeMade(db, conversation);
    expect(made.map((m) => [m.verb, m.address, m.title ?? null])).toEqual([
      ['created', d.ref, RECORD.title],
      ['saved', d.ref, 'Orders go through the Shop API alone'],
      ['saved', `${s.ws.slug}/made-notes`, null],
    ]);
    expect(made[0]!.link).toEndWith(`/decisions/${d.ref}`);
    expect(made[2]!.version).toBeString();
    // Taken once: the next step finds none.
    expect(await takeMade(db, conversation)).toEqual([]);
  });

  test("a step's end carries what was noted while it ran, though its answer says nothing of it, and a turn starts with none left from before", async () => {
    const h = (bench = await hostBench());
    h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PEAR'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    const db = h.t.ctx.db;
    const sprout = { conversation: c.id } as Principal;
    const thing = { verb: 'saved' as const, address: 'harbor/berth-deck', version: '01JXD', link: 'https://hub.example.com/w/harbor/berth-deck' };
    const post = (lines: readonly unknown[]) => h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: lines.map((l) => JSON.stringify(l)) });
    const at = Number((await db.query<{ n: number }>('select n from sprout_hosted where conversation_id = $1', [c.id]))[0]!.n);
    // A note from no step, such as an act the person sent, is gone once a turn starts.
    await noteMade(db, sprout, { ...thing, address: 'harbor/old-plan' });
    await post([
      { conversation: c.id, n: at + 1, event: { kind: 'turn.started', turn: 'trn_made', model: 'claude-opus-5-5', message: '' } },
      { conversation: c.id, n: at + 2, event: { kind: 'tool.started', turn: 'trn_made', call: 'call_made', name: 'Bash', input: { command: 'curl' } } },
    ]);
    await noteMade(db, sprout, thing);
    await post([{ conversation: c.id, n: at + 3, event: { kind: 'tool.ended', call: 'call_made', output: 'line one\n[cut at 20000 characters]', error: false } }]);
    const ended = await db.query<{ body: { made?: unknown } }>("select body from sprout_events where conversation_id = $1 and body->>'kind' = 'tool.ended' and body->>'call' = 'call_made'", [c.id]);
    expect(ended.map((r) => r.body.made)).toEqual([[thing]]);
    expect(await db.query('select 1 from sprout_made where conversation_id = $1', [c.id])).toEqual([]);
  });
});
