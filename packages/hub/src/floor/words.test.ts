/** How the Floor says a run: its agent's name, how it stands, and its cost. */
import { describe, expect, test } from 'bun:test';
import type { FloorRun } from './read.ts';
import { agentName, money, runStatus } from './words.ts';

const at = new Date(Date.now() - 41 * 60_000).toISOString();
const base: FloorRun = {
  id: 'run-a',
  name: 'Take the next item',
  agent: { id: 'agt_1', name: 'beacon', host: 'studio-mac', client: 'claude-code' },
  person: { id: 'u1', name: 'Ada Example' },
  state: 'working',
  live: true,
  item: { key: 'BCN-1', workspace: 'beacon', title: 'A reader sees what waits on them', state: 'doing', class: 'in-progress' },
  claimed: true,
  items: 1,
  last: { what: 'moved todo → doing', key: 'BCN-1', workspace: 'beacon', at },
  started: at,
  heard: new Date().toISOString(),
  ended: null,
  stop: null,
  spend: { amount: 1.12, currency: 'USD' },
  asks: null,
  summary: null,
  resumed: false,
  waits: null,
  job: null,
};

describe('the Floor in words', () => {
  test('an agent is named with its machine once', () => {
    expect(agentName(base.agent)).toBe('beacon · studio-mac');
    expect(agentName({ name: 'beacon on studio-mac', host: 'studio-mac' })).toBe('beacon on studio-mac');
  });

  test('a run that closed says so', () => {
    const exited: FloorRun = { ...base, state: 'stopped', claimed: false, live: false, stop: { how: 'exited', at, resumable: false } };
    expect(runStatus(exited, 'u1').text).toBe('closed');
  });

  test('a question waits on the reader when they own the item', () => {
    expect(runStatus({ ...base, asks: { owner: 'u1' } }, 'u1')).toEqual({ text: 'waits on you', tone: 'wait' });
    expect(runStatus({ ...base, asks: { owner: 'u2' } }, 'u1').text).toBe('waits on an answer');
    expect(money(3.4, 'eur')).toBe('3.40 EUR');
  });
});
