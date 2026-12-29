/**
 * The preview hub's chats opened on items (VAN-5087), one at each stop: one
 * that asked Ada something, one that stopped partway, one whose design
 * waits on her yes, two whose items moved on, one that builds, and two
 * that only ask. Each says its job and its item wherever it is named.
 */
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { tidyConversations } from '../packages/hub/src/sprout/tidy.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

const DONE_WHEN = '## Done when\n\n- [ ] The build stops while a setting is missing.\n- [ ] The release waits until the setting is there.\n';

interface Seeded {
  readonly title: string;
  readonly works?: 'step' | 'start';
  readonly body?: string;
  readonly size?: string;
  readonly says: string;
  readonly state: 'done' | 'waiting' | 'working';
  /** Its item leaves the step, this many hours ago. */
  readonly left?: number;
  readonly minutes: number;
}

const CHATS: readonly Seeded[] = [
  { title: 'A breaking release gets its settings before it deploys', works: 'step', body: DONE_WHEN, size: 'S', says: 'The design is on the item, with a size and two Done when lines. Approve it on the page when it looks right to you.', state: 'done', minutes: 4 },
  { title: 'The nightly report says which stores it skipped', works: 'step', says: 'Should a store that is closed for the day count as skipped?', state: 'waiting', minutes: 9 },
  { title: 'A planned resize applies on the first try', works: 'step', body: DONE_WHEN, says: 'I read how a resize runs today, and wrote what done means on the item.', state: 'done', minutes: 16 },
  { title: 'Every cloud setup is seen and run from one place', works: 'start', body: DONE_WHEN, size: 'M', says: 'I am reading how each setup is run today.', state: 'working', minutes: 31 },
  { title: 'New tills join their group without a hand', says: 'It adds each new till to its group the first time the till signs in.', state: 'done', minutes: 48 },
  { title: 'The price page shows when a price last moved', works: 'step', body: DONE_WHEN, size: 'S', says: 'The design is on the item. Approve it when it looks right to you.', state: 'done', left: 0, minutes: 62 },
  { title: 'A refund shows on the same day it is made', works: 'step', body: DONE_WHEN, size: 'S', says: 'The design is on the item. Approve it when it looks right to you.', state: 'done', left: 20, minutes: 75 },
  { title: 'The stock count ends before the doors open', says: 'The count starts an hour earlier now, so it is done by nine.', state: 'done', minutes: 90 },
];

export async function seedStepChats(t: TestApp, call: Call, owner: Owner, space: string): Promise<void> {
  const { ctx } = t;
  await call('POST', `/workspaces/${space}/documents`, { name: 'Beacon build kind', yaml: 'title: Beacon build\nkind: { prefix: BCB, name: Beacon build, base: agentic-work }\nviews: []\n' });
  for (const [n, s] of CHATS.entries()) {
    const { key } = (await call('PUT', '/items', { kind: 'BCB', title: s.title, owner: 'me', ...(s.body ? { body: s.body } : {}), ...(s.size ? { labels: { size: s.size } } : {}) })) as { key: string };
    const [item] = await ctx.db.query<{ id: string }>('select id from item_rows where key = $1', [key]);
    const c = await createConversation(ctx.db, owner, '', SHARED_HOST, undefined, undefined, { id: item!.id, ...(s.works ? { works: s.works } : {}) }, s.works ? undefined : `item:${item!.id}`);
    const turn = `trn_step_${n}`;
    const ended: EventBody[] = s.state === 'working' ? [] : [{ kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 900, output: 60, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, ms: 1800 }, { kind: 'state', state: s.state }];
    await append(ctx.db, c.id, [
      { kind: 'about', about: { href: `/w/${space}/work/${key}`, title: `${key}: ${s.title}`, text: `# ${key}: ${s.title}\n\nWhat the item says.`, ...(s.works ? { works: true as const } : {}) } },
      { kind: 'titled', title: `${key}: ${s.title}` },
      { kind: 'state', state: 'working' },
      { kind: 'turn.started', turn, model: 'claude-sonnet' },
      { kind: 'text', turn, block: 0, delta: s.says },
      ...ended,
    ]);
    if (s.left !== undefined) await call('POST', `/items/${key}/move`, { to: 'ready' });
    await ctx.db.query("update sprout_conversation_rows set created_at = created_at - make_interval(mins => $2 + 25), updated_at = updated_at - make_interval(mins => $2), visited_at = case when $3 then now() end where id = $1", [c.id, s.minutes, s.works !== undefined]);
    await tidyConversations(ctx);
    if (s.left) {
      await ctx.db.query('update sprout_conversation_rows set settled_at = settled_at - make_interval(hours => $2), created_at = created_at - make_interval(hours => $2), updated_at = updated_at - make_interval(hours => $2) where id = $1', [c.id, s.left]);
      await ctx.db.query("update item_events set at = at - make_interval(hours => $2) where item_id = $1 and type = 'moved'", [item!.id, s.left]);
      await ctx.db.query('update item_rows set state_since = state_since - make_interval(hours => $2) where id = $1', [item!.id, s.left]);
    }
  }
}
