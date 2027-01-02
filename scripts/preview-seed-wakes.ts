/**
 * The preview hub's chief of staff at work (preview-hub.ts calls it): the
 * conversation of the day before, where the hub woke it with news of Ada's
 * work. It holds one of each thing the chat draws a wake as (VAN-5041
 * point 15): two items that shipped, which wake nobody, one live and one
 * not yet, a wake with nothing new, two things at once, a question Ada answered, one she talked past, and a step and a
 * question that wait at the end. Its days are in her history, so her talk for today stays short.
 */
import { clockIn } from '../packages/hub/src/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { EventBody, NewsLine } from '../packages/hub/src/sprout/contract.ts';
import { dayTitle } from '../packages/hub/src/sprout/day.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { append, dayConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { keepTurnThings } from '../packages/hub/src/sprout/turn-things.ts';
import { proveItems } from '../packages/hub/src/tracking/commits.ts';
import { wakeWords, YOURS } from '../packages/hub/src/tracking/wake-words.ts';

/** An item by its key and title. */
export interface Named {
  readonly key: string;
  readonly title: string;
}

export interface Woken {
  readonly shipped: readonly [Named, Named];
  readonly stopped: Named;
  readonly yours: Named;
  /** An item whose question Ada answered, one she talked past, and one she has not. */
  readonly answered: Named;
  readonly buried: Named;
  readonly open: Named;
  /** An item with a step only she can do. */
  readonly step: Named;
}

export async function seedWakes(t: TestApp, owner: Owner, w: Woken): Promise<void> {
  const { ctx } = t;
  const day = clockIn(ctx.config.TIME_ZONE, Date.now() - 86_400_000).day;
  const { row } = await dayConversation(ctx.db, owner, '', day, dayTitle(day), { host: SHARED_HOST });
  const question = async (n: Named): Promise<string> =>
    (await ctx.db.query<{ id: string }>("select e.data->>'id' as id from item_events e join item_rows i on i.id = e.item_id where i.org_id = $1 and i.key = $2 and e.type = 'asked' order by e.position desc limit 1", [owner.orgId, n.key]))[0]!.id;
  let n = 0;
  const say = async (sent: Omit<Extract<EventBody, { kind: 'sent' }>, 'kind' | 'id'>, words: string, ms: number, reads: readonly Named[] = []): Promise<void> => {
    n += 1;
    const turn = `trn_wake_${n}`;
    const steps = reads.flatMap((r, i): EventBody[] => [
      { kind: 'tool.started', turn, call: `wake-${n}-${i}`, name: 'mcp__vantage__vantage_read', input: { addresses: [`${r.key}#card`] } },
      { kind: 'tool.ended', call: `wake-${n}-${i}`, output: `=== ${r.key}#card  version 3  lines 1-4 of 20  link [${r.key} (${r.title})](http://localhost/w/beacon/work/${r.key}) ===\nstate: open`, error: false },
    ]);
    await append(ctx.db, row.id, [
      { kind: 'sent', id: `msg_wake_${n}`, ...sent },
      { kind: 'state', state: 'working' },
      { kind: 'turn.started', turn, model: 'claude-sonnet' },
      ...steps,
      { kind: 'text', turn, block: 1, delta: words },
      { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 1800, output: 60, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.02, ms },
      { kind: 'state', state: 'done' },
    ]);
    await keepTurnThings(ctx, { userId: owner.userId, conversationId: row.id, turn });
  };
  const wake = (news: readonly NewsLine[], words: string, ms: number, reads: readonly Named[] = []): Promise<void> => {
    const lines = (what: NewsLine['what'], says: string) => news.filter((l) => l.what === what).map((l) => `${l.key} (${l.title}) ${says}`);
    return say({ text: wakeWords('Beacon', { shipped: lines('shipped', 'is done.'), next: [], waits: [...lines('asks', 'asks you: read its card.'), ...lines('needs', 'waits on you.')] }, true), hub: true, news }, words, ms, reads);
  };
  // An item that shipped is a line and no turn; its commit, and the release that carried it, say whether it is live.
  const ship = async (i: Named, tag?: string, says?: string): Promise<void> => {
    n += 1;
    const at = new Date(Date.now() - 86_400_000).toISOString();
    const id = (await ctx.db.query<{ id: string }>('select id from item_rows where org_id = $1 and key = $2', [owner.orgId, i.key]))[0]!.id;
    await proveItems(ctx, owner.orgId, new Map([[id, [{ repository: 'git.example.com/beacon/app', sha: n.toString(16).padStart(2, 'c').repeat(20), at, ...(tag ? { release: { tag, at } } : {}) }]]]));
    await append(ctx.db, row.id, [{ kind: 'news', id: `nws_wake_${n}`, news: [{ what: 'shipped', ...i, ...(says ? { says } : {}) }] }]);
  };

  await say({ text: 'Start the checkout work in Beacon, and tell me when it ships.' }, 'I started it. The first item is with a builder now.', 4_200);
  await ship(w.shipped[0], 'v2.20.0', 'The last item of your plan');
  await wake([], 'Nothing to add.', 3_400);
  await ship(w.shipped[1]);
  await wake([{ what: 'needs', ...w.yours, says: YOURS }, { what: 'stopped', ...w.stopped, says: 'It stopped 3 times with nothing gained.' }], `The last try of ${w.stopped.key} failed on the label printer, which refused the build host.`, 8_100, [w.stopped]);
  await wake([{ what: 'asks', ...w.answered, question: await question(w.answered) }], 'Nothing to add.', 4_800, [w.answered]);
  await wake([{ what: 'asks', ...w.buried, question: await question(w.buried) }], 'The handover is half done, so either answer is safe to give today.', 6_300, [w.buried]);
  await say({ text: 'What is left after this?' }, 'Two items: the queue view, and the reply to the newest message. Both are small.', 3_900);
  await wake([{ what: 'needs', ...w.step, question: await question(w.step) }, { what: 'asks', ...w.open, question: await question(w.open) }], 'The mail service is back since 9 this morning, so a second try should work.', 5_200, [w.open]);
}
