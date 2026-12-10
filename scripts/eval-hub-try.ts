/**
 * Seeds one case's hub and makes the calls named, as the case's run would: a way to see what a case's world answers before a model reads it.
 *
 *   bun scripts/eval-hub-try.ts <case> '<tool> <json arguments>' ...
 */
import { agent } from '../packages/hub/src/mcp/testing.ts';
import { seeded, seedOf } from './eval-hub.ts';

const [name, ...calls] = process.argv.slice(2);
if (!name) throw new Error('usage: bun scripts/eval-hub-try.ts <case> \'<tool> <json arguments>\' ...');
const { t, token, headers, files } = await seeded(await seedOf(name));
const a = await agent(t, { authorization: `Bearer ${token}`, ...headers }, '?tools=all');
for (const [path, text] of Object.entries(files)) console.log(`--- the run's file ${path}\n${text}\n`);
if (!calls.length) console.log((await a.client.listTools()).tools.map((x) => `${x.name}  ${(x.description ?? '').slice(0, 150)}`).join('\n'));
for (const call of calls) {
  const [tool, ...rest] = call.split(' ');
  const r = await a.attempt(tool!, JSON.parse(rest.join(' ') || '{}') as Record<string, unknown>);
  console.log(`--- ${call}${r.isError ? ' (refused)' : ''}\n${r.text}\n`);
}
await t.ctx.db.close();
process.exit(0);
