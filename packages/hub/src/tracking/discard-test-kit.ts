/** What the discard tests share: Ada's goals in her own workspace, where an import put two of them twice and the copies are dropped. */
import { expect } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { move, put } from './write.ts';

export const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const goals = world(async (t) => {
  const ada = await t.bearer('ada');
  const a = ada.principal;
  const mine = (await workspaceAt(t.ctx, a, '~', 'author')).slug;
  expect((await t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: My goals\nkind: { prefix: PER, name: My goals, base: goal }\nviews: []\n' }) })).status).toBe(201);
  await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 40 } }, 'p1');
  await put(t.ctx, a, { kind: 'PER', title: 'Speak once', owner: 'me', labels: { year: 2027, weight: 60 } }, 'p2');
  await put(t.ctx, a, { kind: 'PER', title: 'Learn Go', owner: 'me', labels: { year: 2027, weight: 40 } }, 'p3');
  await put(t.ctx, a, { kind: 'PER', title: 'Speak once', owner: 'me', labels: { year: 2027, weight: 60 } }, 'p4');
  for (const key of ['ADA-3', 'ADA-4']) await move(t.ctx, a, key, { to: 'dropped', note: 'A copy the import made.' }, `drop-${key}`);
  return { ada, a, mine };
});

export async function seeded() {
  const t = await goals();
  return { t, ...t.made };
}
