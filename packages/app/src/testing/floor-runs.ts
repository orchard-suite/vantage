/** A run as the Floor reads it, for the tests of the pages that draw runs. */
import type { FloorRun } from '../../../hub/src/floor/read.ts';

export const RUN_AT = new Date(Date.now() - 41 * 60_000).toISOString();

export const RUN: FloorRun = {
  id: 'run-a',
  name: 'Take the next item',
  agent: { id: 'agt_1', name: 'beacon', host: 'studio-mac', client: 'claude-code' },
  person: { id: 'u1', name: 'Ada Example' },
  state: 'working',
  live: true,
  item: { key: 'BCN-1', workspace: 'beacon', title: 'A reader sees what waits on them', state: 'doing', class: 'in-progress' },
  claimed: true,
  items: 1,
  last: { what: 'moved todo → doing', key: 'BCN-1', workspace: 'beacon', at: RUN_AT },
  started: RUN_AT,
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
