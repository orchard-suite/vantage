/** Every answer has a size limit, and a list names the call that reads on (VAN-0002). */
import { expect, test } from 'bun:test';
import { BUDGET } from '@vantage/mcp';
import { SAMPLE_YAML, testUser, world } from '../testing.ts';
import { agent } from './testing.ts';
import { put, hold } from '../tracking/write.ts';

const EXTRA = 5;
const HOLDERS = 102;

const shop = world(async (t) => {
  const me = await t.bearer('author');
  const a = await agent(t, me.headers);
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const nodes = Array.from({ length: 900 }, (_, i) => `  - name: Service number ${i} with a long name\n    type: api\n    description: ${'x'.repeat(40)}`).join('\n');
  await a.call('vantage_write', { writes: [{ address: `${ws}/sample`, text: SAMPLE_YAML }, { address: `${ws}/big`, text: SAMPLE_YAML }, ...Array.from({ length: BUDGET.listRows + 4 }, (_, i) => ({ address: `${ws}/doc-${i}`, text: SAMPLE_YAML.replace('title: Sample', `title: Sample ${i}`) }))] });
  await a.call('vantage_write', { writes: [{ address: `${ws}/big`, text: SAMPLE_YAML.replace('nodes:\n', `nodes:\n${nodes}\n`) }] });
  for (let i = 1; i <= BUDGET.listRows + EXTRA; i++) await a.call('vantage_comment', { workspace: ws, document: 'sample', text: `note ${i}` });
  await a.call('vantage_write', { writes: [{ address: `${ws}/work`, text: 'title: Work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }] });
  for (let i = 0; i < HOLDERS; i++) {
    await testUser(t.ctx, `holder-${i}`);
    await put(t.ctx, me.principal, { kind: 'SW', title: `Item ${i}` }, `p${i}`);
    await hold(t.ctx, me.principal, `AUTH-${i + 1}`, `holder-${i}@example.com`, `h${i}`);
  }
  return { me, ws };
});

test('a list answers a page and names the call that reads on: comments, a find by count, and a count by holder', async () => {
  const t = await shop();
  const { me, ws } = t.made;
  const a = await agent(t, me.headers);
  const first = await a.call('vantage_comments', { workspace: ws, document: 'sample' });
  expect(first.match(/^\S+ {2}open/gm)?.length).toBe(BUDGET.listRows);
  expect(first).toContain(`${EXTRA} more comments. more: vantage_comments {"workspace":"${ws}","document":"sample","from":${BUDGET.listRows}}`);
  const next = await a.call('vantage_comments', { workspace: ws, document: 'sample', from: BUDGET.listRows });
  expect(next.match(/^\S+ {2}open/gm)?.length).toBe(EXTRA);
  expect(next).toContain(`note ${BUDGET.listRows + EXTRA}`);

  const counted = await a.call('vantage_find', { query: 'orders', in: ws, count: true });
  expect(counted.split('\n').filter((l) => /^\S+: \d+  http:\/\/hub\.test\/w\/\S+$/.test(l)).length).toBe(BUDGET.listRows);
  expect(counted).toContain('more things left out');

  const r = await t.json('/api/v1/items?count=holder', { headers: me.headers });
  expect(Object.keys(r.body['counts'] as object).length).toBe(100);
  expect(r.body['others']).toBe(HOLDERS - 100);
});

test('an answer past the size limit stops at a line at the door and says how to ask for less', async () => {
  const t = await shop();
  const a = await agent(t, t.made.me.headers);
  const diff = await a.call('vantage_diff', { workspace: t.made.ws, document: 'big' });
  expect(diff.length).toBeLessThanOrEqual(BUDGET.answerChars + 300);
  expect(diff).toMatch(/--- stopped at the size limit of 32000 characters, \d+ lines left out\. more: call vantage_diff again for less/);
});
