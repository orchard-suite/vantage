/**
 * The preview hub's standard (preview-hub.ts calls it): lines from Beacon's
 * own records and from Platform's, in several areas and binding words, a
 * proposal that would add a line, and an exception in force on one line,
 * asked for by one person and granted by the steward. Every write goes
 * through the hub's API as that person's.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

export async function seedStandard(call: Call, people: { ada: Headers; sam: Headers }, platform: string): Promise<void> {
  const { ada, sam } = people;
  const base = { decidedOn: '2026-11-24', context: 'Why it was needed.', consequences: 'What follows.' };
  const record = async (who: Headers, prefix: string, extra: Record<string, unknown>): Promise<string> => ((await call(who, 'POST', `/registries/${prefix}/decisions`, { ...base, ...extra })) as { decision: { ref: string } }).decision.ref;
  await call(ada, 'POST', `/workspaces/${platform}/registries`, { prefix: 'PLT', name: 'Platform decisions' });
  const tests = await record(ada, 'PLT', { category: 3, title: 'Tests run where code lands', decision: 'Tests run where code lands, never as a step in a private pipeline.', deciders: ['ada@example.com'], position: { line: 'Tests run where code lands, never as a step in a private pipeline', binding: 'must', binds: ['systems'], topic: 'platform' } });
  await record(ada, 'PLT', { category: 1, title: 'Every agent run logs its cost', decision: 'Every agent run logs its cost against the item it works.', deciders: ['ada@example.com'], position: { line: 'Every agent run logs its cost against the item it works', binding: 'should', binds: ['agents'] } });
  await record(ada, 'BEA', { category: 2, title: 'Whoever submitted the work never approves it', decision: 'Whoever submitted the work never approves it, and the agent that asked never approves.', deciders: ['ada@example.com'], position: { line: 'Whoever submitted the work never approves it', binding: 'must', binds: ['people', 'agents'] } });
  await record(ada, 'BEA', { category: 0, title: 'An item owner may accept a record about that item', decision: "An item's owner may accept a record that governs only that item.", deciders: ['ada@example.com'], position: { line: "An item's owner may accept a record that governs only that item", binding: 'may', binds: ['people'] } });
  await record(sam, 'BEA', { category: 3, status: 'proposed', owner: 'ada@example.com', title: 'A landing fails a case only below its own recent scores', decision: 'A case fails a landing only when it falls clearly below its own recent scores, and a low first look is checked again before it fails.', position: { line: 'An eval case fails a landing only below its own recent scores', binding: 'should', binds: ['agents', 'systems'] } });
  // An exception in force on Platform's tests line, asked for by Sam and granted by Ada, its steward.
  const ends = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const asked = (await call(sam, 'POST', '/text/write', { writes: [{ address: 'exceptions', text: `---\nline: ${tests}\ncovers:\n  scope: platform\nsafeguard: A release still needs the lander's signed proof, and the pipeline checks it first.\nends: ${ends}\n---\n\nBeacon is public. People who send a pull request do not have the lander's machine, so a run on hosted runners gives every pull request a witness.\n` }] })) as { results: { message: string }[] };
  const n = /exceptions\/(\d+)/.exec(asked.results[0]?.message ?? '')?.[1] ?? '1';
  const read = (await call(ada, 'GET', `/text/read?address=exceptions/${n}`)) as { text: string; version: string };
  await call(ada, 'POST', '/text/write', { writes: [{ address: `exceptions/${n}`, text: read.text.replace(/^state: .*$/m, 'state: granted'), base: read.version }] });
}
