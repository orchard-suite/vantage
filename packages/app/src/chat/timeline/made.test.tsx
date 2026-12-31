/** What Sprout made shows as a chip under its answer, and opens as the thing (VAN-5042 point 11). */
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { settle, wire, withWire } from '../../testing/wire.ts';
import type { MadeThing } from '../../../../hub/src/sprout/contract.ts';
import type { EntryOf } from '../state/conversation.ts';
import { madeRowsOf, madeThingsOf, type MadeRow as Row } from './made.ts';
import { MadeRow } from './made-row.tsx';

withDom();
withWire();

const call = (id: string, name: string, output: string, error = false): EntryOf<'tool'> => ({ kind: 'tool', id, seq: 1, at: '2026-12-09T15:00:00.000Z', turn: 't1', name, input: {}, ended: { at: '2026-12-09T15:00:01.000Z', output, error } }) as EntryOf<'tool'>;

const DECK = 'saved harbor/berth-deck version 01JXB. https://hub.example.com/w/harbor/berth-deck';

describe('the things a run of steps made', () => {
  test("a card for each, once, with its last version and its page in this app; a failed call or another server's is none", () => {
    const rows = madeRowsOf([
      call('c1', 'mcp__vantage__vantage_write', 'saved harbor/berth-deck version 01JXA. https://hub.example.com/w/harbor/berth-deck\ncreated HAR-2001: Berths open at dawn https://hub.example.com/w/harbor/decisions/HAR-2001'),
      call('c2', 'mcp__vantage__vantage_patch', DECK),
      call('c3', 'mcp__vantage__vantage_write', DECK.replace('01JXB', '01JXC'), true),
      call('c5', 'mcp__vantage__call', `200 OK\n${JSON.stringify({ results: [{ address: 'files/DOC1', status: 'saved', version: '"{D},3"', link: 'https://hub.example.com/files/DOC1', message: 'saved files/DOC1 version "{D},3" as a new version of Rollout.docx' }] })}`),
      call('c4', 'mcp__other__write', 'saved elsewhere/doc version 1. https://other.example.com/doc'),
    ]);
    expect(rows.map((r) => [r.thing.address, r.thing.verb, r.thing.version ?? r.thing.title, r.href])).toEqual([
      ['HAR-2001', 'created', 'Berths open at dawn', '/w/harbor/decisions/HAR-2001'],
      ['harbor/berth-deck', 'saved', '01JXB', '/w/harbor/berth-deck'],
      ['files/DOC1', 'saved', '"{D},3"', '/files/DOC1'],
    ]);
  });

  test('what the hub noted a step wrote is its card, whatever tool carried it and however its answer came back', () => {
    const noted = (c: EntryOf<'tool'>, made: readonly MadeThing[]): EntryOf<'tool'> => ({ ...c, ended: { ...c.ended!, made } });
    const rows = madeRowsOf([
      // A record made by a plain call to the API, whose answer is the record and no line.
      noted(call('c1', 'Bash', '{"decision":{"ref":"HAR-2002"}}'), [{ verb: 'created', address: 'HAR-2002', title: 'Moorings are booked a week ahead', link: 'https://hub.example.com/w/harbor/decisions/HAR-2002' }]),
      // A save whose answer was cut before its line.
      noted(call('c2', 'mcp__vantage__vantage_write', `${'x'.repeat(20)}\n[cut at 20000 characters]`), [{ verb: 'saved', address: 'harbor/berth-deck', version: '01JXD', link: 'https://hub.example.com/w/harbor/berth-deck' }]),
    ]);
    expect(rows.map((r) => [r.thing.address, r.thing.verb, r.thing.version ?? r.thing.title, r.href])).toEqual([
      ['HAR-2002', 'created', 'Moorings are booked a week ahead', '/w/harbor/decisions/HAR-2002'],
      ['harbor/berth-deck', 'saved', '01JXD', '/w/harbor/berth-deck'],
    ]);
  });
});

const ROW: Row = { kind: 'made', id: 'made:c2:harbor/berth-deck', at: '2026-12-09T15:00:00.000Z', turn: 't1', thing: { verb: 'saved', address: 'harbor/berth-deck', version: '01JXB', link: 'https://hub.example.com/w/harbor/berth-deck' }, href: '/w/harbor/berth-deck' };
const HEAD = { id: 'd1', name: 'Berth plan for the winter', headVersion: { id: '01JXB', parent: '01JXA' } };

describe("a made thing's chip", () => {
  test('a turn that saved one thing in two runs of steps shows it once, still as new, with its last version', () => {
    const [row] = madeThingsOf('t1', [{ ...ROW, thing: { ...ROW.thing, verb: 'created', title: 'Berth plan' } }, { ...ROW, id: 'made:c3:harbor/berth-deck', thing: { ...ROW.thing, version: '01JXC' } }]);
    expect(row?.things.map((t) => [t.thing.verb, t.thing.title, t.thing.version])).toEqual([['created', 'Berth plan', '01JXC']]);
  });

  test('Undo brings back the version before the change, only while it is still the newest', async () => {
    const sent = wire(() => HEAD);
    const v = render(<MadeRow row={ROW} />);
    await settle();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: "Undo Sprout's change to Berth plan for the winter" })));
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/documents/d1/restore', method: 'POST', body: { version: '01JXA', expectedVersion: '01JXB' } });
    v.getByText('Undone');
    expect(v.queryByRole('button', { name: /Undo/ })).toBeNull();

    wire(() => ({ ...HEAD, headVersion: { id: '01JXZ', parent: '01JXB' } }));
    const later = render(<MadeRow row={{ ...ROW, id: 'made:c9:harbor/berth-deck' }} />);
    await settle();
    later.getByTitle(/Changed again since/);
    expect(later.queryByRole('button', { name: /Undo/ })).toBeNull();
  });

});
