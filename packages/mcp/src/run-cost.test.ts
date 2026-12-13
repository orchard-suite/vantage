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
    // The run its first hook kept wins over the id the runtime names after a clear.
    expect(sessionRun({ VANTAGE_SESSION_RUN: 'first-session', CLAUDE_CODE_SESSION_ID: RUN })).toBe('first-session');
    expect(sessionRun({ VANTAGE_SESSION_RUN: ' ', CLAUDE_CODE_SESSION_ID: RUN })).toBe(RUN);
  });

  test('a cost is an amount, a currency, and its tokens, with the seconds worked when given, from the last line', () => {
    expect(parseCost('{"level":"info"}\n{"amount":1.25,"currency":"USD","tokens":4200}\n')).toEqual({ cost: { amount: 1.25, currency: 'USD', tokens: 4200 } });
    expect(parseCost('{"amount":0.5,"currency":"EUR","seconds":900.4}')).toEqual({ cost: { amount: 0.5, currency: 'EUR' }, seconds: 900 });
    expect(parseCost('{"amount":0.5,"currency":"EUR","seconds":-1}')).toEqual({ cost: { amount: 0.5, currency: 'EUR' } });
    for (const bad of ['', 'not json', '{"amount":-1,"currency":"USD"}', '{"amount":"1","currency":"USD"}', '{"amount":1,"currency":"dollars"}', '[1]']) expect(parseCost(bad)).toBeUndefined();
  });

  test('the command runs with the run id, then the claim time when known, and any failure leaves the cost out', async () => {
    const logs: string[] = [];
    // Worked 600 seconds over the whole run, 120 since the claim.
    const meter = script('if [ -n "$3" ]; then s=120; else s=600; fi; echo "{\\"amount\\":2,\\"currency\\":\\"USD\\",\\"tokens\\":10,\\"seconds\\":$s,\\"run\\":\\"$2\\"}"');
    const ask = costCommand(`${meter} cost`, (l) => logs.push(l))!;
    expect(await ask(RUN)).toEqual({ cost: { amount: 2, currency: 'USD', tokens: 10 }, seconds: 600 });
    expect(await ask(RUN, '2026-12-11T12:00:00.000Z')).toEqual({ cost: { amount: 2, currency: 'USD', tokens: 10 }, seconds: 120 });
    expect(await ask(RUN, 'yesterday')).toBeUndefined();
    expect(await ask('a b')).toBeUndefined();
    expect(await costCommand(script('exit 3'), (l) => logs.push(l))!(RUN)).toBeUndefined();
    expect(await costCommand(script('sleep 5'), (l) => logs.push(l), 200)!(RUN)).toBeUndefined();
    expect(await costCommand(script('echo nothing'), (l) => logs.push(l))!(RUN)).toBeUndefined();
    expect(logs.length).toBe(3);
    expect(costCommand(undefined, () => {})).toBeUndefined();
    expect(costCommand('  ', () => {})).toBeUndefined();
  });
});
