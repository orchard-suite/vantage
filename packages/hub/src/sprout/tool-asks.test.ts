import { expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import type { Answer, Ask } from './contract.ts';
import { answerTool, SECRET_TOOL_ID, type ToolAsks } from './tool-asks.ts';

function asker(t: Awaited<ReturnType<typeof testApp>>, answer: Answer | undefined) {
  const asked: Ask[] = [];
  let planned = 0;
  const asks: ToolAsks = { db: t.ctx.db, orgId: 'default', ask: async (body) => (asked.push(body), answer), planTaken: async () => void planned++ };
  return { asks, asked, planned: () => planned };
}

test('a secret ask waits on the person, says when it replaces one, and goes on only once the value is saved', async () => {
  const t = await testApp();
  const input = { name: 'orrery/read', label: 'The Orrery read token', reason: 'The Orrery connector reads the catalog with it.' };
  const saved = asker(t, { saved: true });
  expect(await answerTool(SECRET_TOOL_ID, input, saved.asks)).toEqual({ behavior: 'allow', updatedInput: input });
  expect(saved.asked).toEqual([{ kind: 'secret', ...input, replaces: false }]);
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, 'default', 'orrery/read', 'v1');
  const declined = asker(t, { note: 'not now' });
  expect(await answerTool(SECRET_TOOL_ID, input, declined.asks)).toEqual({ behavior: 'deny', message: 'The person did not give it: not now' });
  expect(declined.asked[0]).toMatchObject({ kind: 'secret', replaces: true });
  expect(await answerTool(SECRET_TOOL_ID, input, asker(t, undefined).asks)).toEqual({ behavior: 'deny', message: 'The person did not give it. Nothing was stored.' });
  // A name the store would refuse is refused before any card shows.
  const bad = asker(t, { saved: true });
  expect((await answerTool(SECRET_TOOL_ID, { ...input, name: 'no spaces' }, bad.asks))?.behavior).toBe('deny');
  expect(bad.asked).toEqual([]);
  await t.ctx.db.close();
});

test('a question and a plan wait on the person as before, and any other tool runs as asked', async () => {
  const t = await testApp();
  const plan = asker(t, { allow: true });
  expect(await answerTool('ExitPlanMode', { plan: '1. Draw it' }, plan.asks)).toEqual({ behavior: 'allow', updatedInput: { plan: '1. Draw it' } });
  expect(plan.planned()).toBe(1);
  expect(await answerTool('ExitPlanMode', { plan: 'x' }, asker(t, { allow: false, note: 'smaller' }).asks)).toEqual({ behavior: 'deny', message: 'The person wants the plan changed: smaller' });
  expect(await answerTool('mcp__vantage__vantage_read', {}, asker(t, undefined).asks)).toBeUndefined();
  await t.ctx.db.close();
});
