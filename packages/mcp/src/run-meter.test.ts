import { expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hook, itemCall, priceActions } from './run-meter.mjs';

const RUN = '3f0c9a52-1d7e-4b8a-9c11-2b6f8e4d0a71';
const CLAIMED = '2026-12-11T12:00:00.000Z';
const COST = { amount: 2, currency: 'USD', tokens: 10 };

/** A meter that prints 120 seconds since a claim time it was given, and 600 for the whole run. */
function meter(): string {
  const path = join(mkdtempSync(join(tmpdir(), 'vantage-meter-')), 'meter');
  writeFileSync(path, '#!/bin/sh\nif [ -n "$3" ]; then s=120; else s=600; fi\necho "{\\"amount\\":2,\\"currency\\":\\"USD\\",\\"tokens\\":10,\\"seconds\\":$s}"\n');
  chmodSync(path, 0o755);
  return `${path} cost`;
}

test('a finish carries the cost and seconds of its run: the meter fills what it lacks and keeps what it names (VAN-3010, VAN-3124)', async () => {
  // a finish with no cost or seconds gets the cost, and the seconds since this session claimed the item
  {
    const asked: Array<string | undefined> = [];
    const claims = new Map<string, string>();
    const costOf = async (_run: string, since?: string) => (asked.push(since), { cost: COST, seconds: 120 });
    await priceActions([{ item: 'SW-12', claim: true }], claims, costOf, RUN, CLAIMED);
    const finish: { item: string; finish: { proof: string; seconds?: number } } = { item: 'SW-12', finish: { proof: 'tests pass' } };
    const [done] = await priceActions([finish], claims, costOf, RUN, '2026-12-11T12:30:00.000Z');
    expect(done).toEqual({ item: 'SW-12', finish: { proof: 'tests pass', cost: COST, seconds: 120 } } as typeof finish);
    expect(asked).toEqual([CLAIMED]);
    expect(claims.size).toBe(0);
  }
  // a finish that names its own cost and seconds, or an item this session never claimed, keeps what it names
  {
    const asked: Array<string | undefined> = [];
    const costOf = async (_run: string, since?: string) => (asked.push(since), { cost: COST, seconds: 120 });
    const named = { item: 'SW-12', finish: { seconds: 30, cost: { amount: 1, currency: 'USD' } } };
    expect((await priceActions([named], new Map([['SW-12', CLAIMED]]), costOf, RUN, CLAIMED))[0]).toBe(named);
    const [unclaimed] = await priceActions([{ item: 'SW-13', finish: {} }], new Map(), costOf, RUN, CLAIMED);
    expect(unclaimed).toEqual({ item: 'SW-13', finish: { cost: COST } });
    // No minute worked reads as the meter not knowing yet.
    const [idle] = await priceActions([{ item: 'SW-14', finish: {} }], new Map([['SW-14', CLAIMED]]), async () => ({ cost: COST, seconds: 0 }), RUN, CLAIMED);
    expect(idle).toEqual({ item: 'SW-14', finish: { cost: COST } });
    expect(asked).toEqual([undefined]);
  }
  // the hook keeps the claim time across calls and answers the finish with what the meter added
  {
    const claims = join(mkdtempSync(join(tmpdir(), 'vantage-claims-')), 'claims.json');
    const call = (actions: unknown[]) => JSON.stringify({ tool_name: 'mcp__plugin_vantage_vantage__vantage_tool', tool_input: { tool: 'vantage_item', arguments: { actions } } });
    expect(await hook(call([{ item: 'SW-12', claim: true }]), claims, RUN, meter(), () => {}, CLAIMED)).toBe('');
    expect(JSON.parse(readFileSync(claims, 'utf8'))).toEqual({ 'SW-12': CLAIMED });
    const out = JSON.parse(await hook(call([{ item: 'SW-12', finish: { proof: 'tests pass' } }]), claims, RUN, meter(), () => {}));
    expect(out).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: { tool: 'vantage_item', arguments: { actions: [{ item: 'SW-12', finish: { proof: 'tests pass', cost: COST, seconds: 120 } }] } } } });
    expect(JSON.parse(readFileSync(claims, 'utf8'))).toEqual({});
  }
});

test('the hook finds the item actions in the tool and its door, and a meter that fails leaves the call as it was', async () => {
  // the hook finds the item actions in the item tool and in the door that calls it
  {
    const actions = [{ item: 'SW-12', claim: true }];
    expect(itemCall('mcp__plugin_vantage_vantage__vantage_item', { actions })?.actions).toEqual(actions);
    const door = itemCall('mcp__plugin_vantage_vantage__vantage_tool', { tool: 'vantage_item', arguments: { actions } });
    expect(door?.with([])).toEqual({ tool: 'vantage_item', arguments: { actions: [] } });
    expect(itemCall('mcp__plugin_vantage_vantage__vantage_tool', { tool: 'vantage_history', arguments: { actions } })).toBeUndefined();
    expect(itemCall('mcp__plugin_vantage_vantage__vantage_read', { actions })).toBeUndefined();
  }
  // a meter that fails, or no meter, leaves the call as it was
  {
    const claims = join(mkdtempSync(join(tmpdir(), 'vantage-claims-')), 'claims.json');
    const finish = JSON.stringify({ tool_name: 'mcp__vantage__vantage_item', tool_input: { actions: [{ item: 'SW-12', finish: {} }] } });
    expect(await hook(finish, claims, RUN, '/nonexistent/meter', () => {})).toBe('');
    expect(await hook(finish, claims, RUN, undefined, () => {})).toBe('');
    expect(await hook('not json', claims, RUN, meter(), () => {})).toBe('');
  }
});

