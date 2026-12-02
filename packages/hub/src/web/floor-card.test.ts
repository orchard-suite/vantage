/** The Floor card (VAN-5017): one design, with the acts open for where the run stands. */
import { describe, expect, test } from 'bun:test';
import type { FloorRun } from '../floor/read.ts';
import { agentName, floorCard, money, runStatus } from './floor-card.ts';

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
};

describe('the Floor card', () => {
  test('a working run: face, key chip, last act, time, spend, Steer and Stop', () => {
    const html = floorCard(base, { reader: 'u1' });
    expect(html).toContain('<span class="ag-face');
    expect(html).toContain('<a class="key" href="/w/beacon/work/BCN-1">BCN-1</a>');
    expect(html).toContain('Moved todo → doing');
    expect(html).toContain('41 m');
    expect(html).toContain('$1.12 spent');
    expect(html).toContain('data-steer');
    expect(html).toContain('data-run-act="stop"');
    expect(html).not.toContain('data-run-act="resume"');
    expect(agentName(base.agent)).toBe('beacon · studio-mac');
  });

  test('a last act on another item than the one it holds names that item', () => {
    const html = floorCard({ ...base, last: { what: 'released: the run finished its work on it', key: 'BCN-7', workspace: 'beacon', at } }, { reader: 'u1' });
    expect(html).toContain('Last, on <a class="key" href="/w/beacon/work/BCN-7">BCN-7</a>: <b>released: the run finished its work on it</b>');
  });

  test('a stopped run offers Resume while it beats, and only its page once it has ended', () => {
    const stopped: FloorRun = { ...base, state: 'stopped', claimed: false, stop: { how: 'stopped', by: 'Ada Example', at, resumable: true } };
    expect(floorCard(stopped, { reader: 'u1' })).toContain('data-run-act="resume"');
    expect(floorCard(stopped, { reader: 'u1' })).toContain('Stopped by <b>Ada Example</b>');
    const exited: FloorRun = { ...stopped, live: false, stop: { how: 'exited', at, resumable: false } };
    const html = floorCard(exited, { reader: 'u1' });
    expect(html).not.toContain('data-run-act');
    expect(html).toContain('Open the run');
    expect(runStatus(exited, 'u1').text).toBe('exited');
  });

  test('a question waits on the reader when they own the item', () => {
    expect(runStatus({ ...base, asks: { owner: 'u1' } }, 'u1')).toEqual({ text: 'waits on you', tone: 'wait' });
    expect(runStatus({ ...base, asks: { owner: 'u2' } }, 'u1').text).toBe('waits on an answer');
    expect(money(3.4, 'eur')).toBe('3.40 EUR');
  });
});
