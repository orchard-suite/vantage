/**
 * The preview hub's promises to the people who ask a space for work
 * (VAN-3155 point 16): two of its groups are promised a first answer, its
 * waiting requests are of a type and of an age, and one waits on the person
 * who asked, so the queue shows both of its parts. Runs last: every request
 * it dates is filed by then.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { ask } from '../packages/hub/src/tracking/questions.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

/** Each request by the words of its title: its type, and how many days ago it came. */
const ASKED: readonly (readonly [words: string, type: 'question' | 'problem' | 'label', days: number])[] = [
  ['two labels', 'label', 0],
  ['label printer', 'problem', 5],
  ['gate code', 'question', 1],
];

export async function seedTargets(t: TestApp, call: Call, owner: Principal, space: string): Promise<void> {
  const db = t.ctx.db;
  await call('PATCH', `/workspaces/${space}`, {
    settings: {
      lanes: [
        { name: 'Team', holders: ['writers'], gate: { weigh: false }, targets: { answer: 8, resolve: 40 } },
        { name: 'Managers', holders: ['managers'], gate: { weigh: false }, targets: { answer: 4, resolve: 24 } },
        { name: 'Everyone else', holders: [], gate: { weigh: true }, targets: { answer: 16 } },
      ],
    },
  });
  for (const [words, type, days] of ASKED) {
    const [r] = await db.query<{ id: string; key: string }>("select id, key from items where org_id = $1 and title ilike '%' || $2 || '%' and class = 'not-started' and asker_id is not null order by created_at desc limit 1", [owner.orgId, words]);
    if (!r) throw new Error(`no request waits that says ${words}`);
    await call('PUT', '/items', { item: r.key, labels: { type } });
    await db.query("update item_events set at = at - $2 * interval '1 day' where item_id = $1", [r.id, days]);
    if (type === 'question') await ask(t.ctx, { ...owner, via: 'session' }, r.key, 'Which stores do your drivers leave from?', crypto.randomUUID(), { header: 'Which stores', words: true, why: 'Two stores use another map.' });
  }
}
