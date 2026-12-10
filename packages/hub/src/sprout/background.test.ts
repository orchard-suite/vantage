import { describe, expect, test } from 'bun:test';
import type { PermissionResult, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { ended, kinds, rig } from './run-rig.ts';
import { enqueue } from './store.ts';
import { done, failed } from './testing.ts';
import { STEPS_SPENT } from './translate.ts';

const CARD = { usd: 5, steps: 120 };

describe('a turn sent to the background (ORC-0071 point 6)', () => {
  test('runs in a session of its own on its card, never waits for its person, and lets that session go when it ends', async () => {
    let asked: PermissionResult | null = null;
    const r = await rig([
      async ({ say }) => say(done(0.01)),
      async ({ say, ask }) => {
        asked = await ask('AskUserQuestion', 'a1', { questions: [] });
        say(done(0.02));
      },
      async ({ say }) => say(done(0.01)),
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Hello', undefined);
    await r.run.pump();
    await r.until(ended(1));
    await enqueue(r.ctx.db, r.row.id, 'Sum the quarter', { background: CARD });
    await r.run.pump();
    await r.until(ended(2));
    await enqueue(r.ctx.db, r.row.id, 'Thanks', undefined);
    await r.run.pump();
    await r.until(ended(3));
    // Its allowance is the card's, and its session is not the warm one before it, nor the one after it.
    expect(r.cards).toEqual([undefined, CARD, undefined]);
    expect(r.claude.starts.map((o) => o.background)).toEqual([undefined, CARD, undefined]);
    expect(asked).toMatchObject({ behavior: 'deny', message: expect.stringContaining('background') });
    const es = await r.events();
    expect(es.filter((e) => e['kind'] === 'sent').map((e) => e['background'])).toEqual([undefined, CARD, undefined]);
    expect(kinds(es)).not.toContain('ask');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn Claude Code ends at the most steps its seat may take says so', async () => {
    const r = await rig([async ({ say }) => say({ ...failed(0.03, []), subtype: 'error_max_turns' } as SDKMessage)]);
    await enqueue(r.ctx.db, r.row.id, 'Sum the year', { background: CARD });
    await r.run.pump();
    await r.until(ended(1));
    expect((await r.events()).find((e) => e['kind'] === 'turn.ended')).toMatchObject({ outcome: 'failed', error: STEPS_SPENT });
    await r.run.close();
    await r.ctx.db.close();
  });
});
