import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { costCommand, parseCost, sessionRun } from './run-cost.ts';

const RUN = '3f0c9a52-1d7e-4b8a-9c11-2b6f8e4d0a71';

function script(body: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'vantage-cost-')), 'meter');
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

describe('the run cost meter (VAN-3010)', () => {
  test("the run is the runtime's own session id when it has a usable one", () => {
    expect(sessionRun({ CLAUDE_CODE_SESSION_ID: RUN })).toBe(RUN);
    expect(sessionRun({ CLAUDE_CODE_SESSION_ID: 'a b' })).toBeUndefined();
    expect(sessionRun({})).toBeUndefined();
  });

  test('a cost is an amount, a currency, and its tokens, from the last line', () => {
    expect(parseCost('{"level":"info"}\n{"amount":1.25,"currency":"USD","tokens":4200}\n')).toEqual({ amount: 1.25, currency: 'USD', tokens: 4200 });
    expect(parseCost('{"amount":0.5,"currency":"EUR"}')).toEqual({ amount: 0.5, currency: 'EUR' });
    for (const bad of ['', 'not json', '{"amount":-1,"currency":"USD"}', '{"amount":"1","currency":"USD"}', '{"amount":1,"currency":"dollars"}', '[1]']) expect(parseCost(bad)).toBeUndefined();
  });

  test('the command runs with the run id last, and any failure leaves the cost out', async () => {
    const logs: string[] = [];
    const meter = script('echo "{\\"amount\\":2,\\"currency\\":\\"USD\\",\\"tokens\\":10,\\"run\\":\\"$2\\"}"');
    const ask = costCommand(`${meter} cost`, (l) => logs.push(l))!;
    expect(await ask(RUN)).toEqual({ amount: 2, currency: 'USD', tokens: 10 });
    expect(await ask('a b')).toBeUndefined();
    expect(await costCommand(script('exit 3'), (l) => logs.push(l))!(RUN)).toBeUndefined();
    expect(await costCommand(script('sleep 5'), (l) => logs.push(l), 200)!(RUN)).toBeUndefined();
    expect(await costCommand(script('echo nothing'), (l) => logs.push(l))!(RUN)).toBeUndefined();
    expect(logs.length).toBe(3);
    expect(costCommand(undefined, () => {})).toBeUndefined();
    expect(costCommand('  ', () => {})).toBeUndefined();
  });
});
