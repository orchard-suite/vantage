/** What an item waits on a person to do follows the gate's self approval rule (VAN-2031), so the Desk never hides an approval the gate allows. */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { kindOf } from './kinds.ts';
import { waitsOn } from './notices.ts';
import type { ItemState } from './state.ts';

const def = kindOf(parseDocumentText(`title: Game work
kind: { prefix: GW, name: Game work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How game work moves
    states:
      - { id: shaping, text: Shaping, class: not-started }
      - { id: ready, text: Ready, class: not-started }
      - { id: declined, text: Declined, class: parked }
    moves:
      - { from: shaping, to: ready, label: approve, who: [owner], approval: true }
      - { from: shaping, to: declined, label: decline, who: [owner], needs: [note] }
`).document!)!;

/** An item a person asked for and owns, which their agent filed and moved to Shaping. */
const asked: ItemState = {
  id: 'i1', orgId: 'o', kindId: 'k', workspaceId: 'w', series: 's', number: 1, key: 'GW-1', ref: null, title: 'Set up the repository', state: 'shaping', class: 'not-started',
  askerId: 'ada', askers: [], next: null, play: null, auto: null, askerAgent: 'agent-1', submitted: null, enteredFrom: 'triage', failed: null, reached: null, holders: [], labels: {}, revision: null, bodyId: null, links: [], claim: null, resume: null, waiter: null, answer: null, showcase: null, owner: { kind: 'user', id: 'ada' }, delegate: null, heldBack: false, live: null, scope: null, workedBy: [], workedIn: {}, watchers: [], rank: null, plan: null, go: null, tags: [], open: false, shares: {}, position: 1, events: 1, notes: 0, files: 0, runs: 0,
  stateSince: '2026-01-01T00:00:00.000Z', began: null, attested: null, grade: null, review: null, discarded: null, footing: null, ticks: [], questions: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', trackedAt: null, activeAt: '2026-01-01T00:00:00.000Z',
};
const ada = { userId: 'ada', teamIds: [] };

describe('what an item waits on its asker to do', () => {
  test('with no setting, it waits on them to approve it first, then to decline it', () => {
    expect(waitsOn(def, asked, ada, new Map())).toEqual(['approve', 'decline']);
  });

  test('where the space turns self approval off, it waits on them only to decline it', () => {
    expect(waitsOn(def, { ...asked, askerAgent: null }, ada, new Map(), true)).toEqual(['decline']);
  });

  test('where self approval is off, the person still approves what their agent submitted', () => {
    expect(waitsOn(def, asked, ada, new Map(), true)).toEqual(['approve', 'decline']);
  });
});
