import { describe, expect, test } from 'bun:test';
import { ABILITIES } from './contract.ts';
import { ReferenceHost, type Flaw } from './reference.ts';
import { CASES, runSuite } from './suite.ts';

const person = 'ada@example.com';
const host = (flaw?: Flaw): ReferenceHost => new ReferenceHost({ person, laterMs: 20, ...(flaw ? { flaw } : {}) });
const run = (h: ReferenceHost): ReturnType<typeof runSuite> => runSuite({ open: () => h.open(), person, waitMs: 8_000 });

describe('the host contract suite', () => {
  test('passes a host that keeps the contract', async () => {
    const report = await run(host());
    expect(report.failed).toEqual([]);
    expect(report.passed).toHaveLength(CASES.length);
  });

  test('passes a host that names every ability, as one that names none passes', async () => {
    const report = await run(new ReferenceHost({ person, laterMs: 20, can: ABILITIES }));
    expect(report.failed).toEqual([]);
    expect(report.passed).toHaveLength(CASES.length);
  });

  const breaks: readonly [Flaw, string][] = [
    ['runs-anyone', "another person's conversation is refused"],
    ['skips-a-number', 'events count from 1 by one, in order'],
    ['forgets-what-was-said', 'resume goes on knowing what was said'],
    ['never-busy', 'send is refused while a turn runs, interrupt stops the turn, and the session goes on'],
    ['runs-a-turn-twice', 'a send the host already took begins nothing when it comes again'],
  ];
  for (const [flaw, name] of breaks) {
    test(`fails a host that ${flaw.replaceAll('-', ' ')}`, async () => {
      const report = await run(host(flaw));
      expect(report.failed.map((f) => f.name)).toContain(name);
    });
  }

  test('passes a host that says it cannot interrupt or send again, and refuses both', async () => {
    const report = await run(new ReferenceHost({ person, laterMs: 20, cannot: ['interrupt', 'stream'] }));
    expect(report.failed).toEqual([]);
  });

  test('fails a host that refuses to interrupt and never said it cannot', async () => {
    const quiet = new ReferenceHost({ person, laterMs: 20, cannot: ['interrupt'] });
    const open = (): ReturnType<ReferenceHost['open']> => {
      const wire = quiet.open();
      const lines = (async function* () {
        for await (const line of wire.lines) yield line.includes('"hello"') ? line.replace(',"cannot":["interrupt"]', '') : line;
      })();
      return { ...wire, lines };
    };
    const report = await runSuite({ open, person, waitMs: 8_000, only: 'interrupt' });
    expect(report.failed).toHaveLength(1);
  });

  test('a host for one person says so, and a suite for another fails its hello', async () => {
    const report = await runSuite({ open: () => host().open(), person: 'grace@example.com', waitMs: 500, only: 'hello' });
    expect(report.failed).toHaveLength(1);
  });
});
