import { describe, expect, test } from 'bun:test';
import { foldTimeline, type RawEvent } from './item-timeline.ts';
import type { EventData } from '../tracking/state.ts';

const ev = (data: Record<string, unknown>, who: { actor?: string; agent?: string } = { actor: 'avery@example.com' }): RawEvent => ({ at: '2026-11-30T12:00:00Z', data: data as unknown as EventData, ...who });
const names = new Map([['u1', 'avery@example.com'], ['u2', 'blake@example.com']]);
const owners = new Map([['user:u1', 'avery@example.com'], ['user:u2', 'blake@example.com']]);

describe("an item's timeline (VAN-5017)", () => {
  test('reads every field change old to new, from what the earlier events set', () => {
    const out = foldTimeline(
      [
        ev({ type: 'created', state: 'planned', title: 'Ship it', labels: { horizon: 'next' }, owner: { kind: 'user', id: 'u1' } }),
        ev({ type: 'changed', labels: { horizon: 'now', size: 'M' } }),
        ev({ type: 'moved', from: 'planned', to: 'building', class: 'in-progress', note: 'Started.' }),
        ev({ type: 'assigned', owner: { kind: 'user', id: 'u2' } }),
        ev({ type: 'changed', title: 'Ship it today' }),
      ],
      names,
      owners,
    );
    expect(out[0]!.changes).toEqual([{ field: 'State', to: 'planned' }, { field: 'Owner', to: 'avery@example.com' }, { field: 'Horizon', to: 'next' }]);
    expect(out[1]!.changes).toEqual([{ field: 'Horizon', from: 'next', to: 'now' }, { field: 'Size', to: 'M' }]);
    expect(out[2]).toMatchObject({ what: 'moved it', changes: [{ field: 'State', from: 'planned', to: 'building' }], text: 'Started.' });
    expect(out[3]!.changes).toEqual([{ field: 'Owner', from: 'avery@example.com', to: 'blake@example.com' }]);
    expect(out[4]!.changes).toEqual([{ field: 'Title', from: 'Ship it', to: 'Ship it today' }]);
  });

  test('says who wrote each entry: a person, an agent for a person, or proof', () => {
    const out = foldTimeline(
      [
        ev({ type: 'claimed', userId: 'u1', until: '2026-11-30T14:00:00Z' }, { actor: 'avery@example.com', agent: 'shop on a laptop' }),
        ev({ type: 'moved', from: 'building', to: 'shipped', class: 'done', grade: 'proven' }, {}),
        ev({ type: 'released', userId: 'u1', how: 'finished' }, { actor: 'avery@example.com', agent: 'shop on a laptop' }),
      ],
      names,
      owners,
    );
    expect(out.map((e) => [e.by, e.who, e.for])).toEqual([
      ['agent', 'shop on a laptop', 'avery@example.com'],
      ['proof', 'Vantage', undefined],
      ['agent', 'shop on a laptop', 'avery@example.com'],
    ]);
    expect(out[0]!.changes).toEqual([{ field: 'Working on it', from: 'Nobody', to: 'avery@example.com' }]);
    expect(out[2]!.changes).toEqual([{ field: 'Working on it', from: 'avery@example.com', to: 'Nobody' }]);
  });

  test('leaves out what only moves its place in a list', () => {
    expect(foldTimeline([ev({ type: 'placed', rank: 'a0' }), ev({ type: 'renewed', until: '2026-11-30T14:00:00Z' })], names, owners)).toEqual([]);
  });

  test("a mirrored item opens with who opened it in the tracker, even when the mirror learned them later, and reads in the tracker's order (VAN-3090)", () => {
    const at = (when: string, data: Record<string, unknown>, who: { actor?: string; tracker?: string }): RawEvent => ({ at: when, data: data as unknown as EventData, ...who });
    const out = foldTimeline(
      [
        at('2026-12-01T22:07:00Z', { type: 'created', state: 'open', title: 'Story', labels: {}, askerId: null, imported: { ticket: 'SHOP-7', url: 'https://example.atlassian.net/browse/SHOP-7', opened: '2026-11-25T14:50:00Z', tracker: 'jira' } }, { tracker: 'jira' }),
        at('2026-12-02T15:40:00Z', { type: 'mirrored', at: '2026-12-01T15:38:00Z', askerId: 'u1' }, { tracker: 'jira' }),
        at('2026-12-02T15:40:00Z', { type: 'tracked', said: { by: 'u1', name: 'Avery Example', at: '2026-11-25T14:57:00Z', ref: 'h1' }, changes: [{ field: 'Description' }] }, { tracker: 'jira' }),
      ],
      names,
      owners,
    );
    expect(out.map((e) => [e.who, e.by, e.what])).toEqual([
      ['avery@example.com', 'person', 'opened it in Jira'],
      ['avery@example.com', 'person', 'changed it in Jira'],
      ['Jira', 'tracker', 'brought it in from SHOP-7'],
    ]);
  });
});

