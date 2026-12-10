/** What Sprout made shows as a card beside its steps, and opens as the thing (VAN-5042 point 11). */
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { settle, wire, withWire } from '../../testing/wire.ts';
import { droppedThing, keepThing, THING_TYPE } from '../../lib/thing-drag.ts';
import type { EntryOf } from '../state/conversation.ts';
import { madeRowsOf, type MadeRow as Row } from './made.ts';
import { MadeRow, OpenThingCtx } from './made-row.tsx';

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
      call('c4', 'mcp__other__write', 'saved elsewhere/doc version 1. https://other.example.com/doc'),
    ]);
    expect(rows.map((r) => [r.thing.address, r.thing.verb, r.thing.version ?? r.thing.title, r.href])).toEqual([
      ['HAR-2001', 'created', 'Berths open at dawn', '/w/harbor/decisions/HAR-2001'],
      ['harbor/berth-deck', 'saved', '01JXB', '/w/harbor/berth-deck'],
    ]);
  });
});

const ROW: Row = { kind: 'made', id: 'made:c2:harbor/berth-deck', at: '2026-12-09T15:00:00.000Z', thing: { verb: 'saved', address: 'harbor/berth-deck', version: '01JXB', link: 'https://hub.example.com/w/harbor/berth-deck' }, href: '/w/harbor/berth-deck' };
const HEAD = { id: 'd1', name: 'Berth plan for the winter', headVersion: { id: '01JXB', parent: '01JXA' } };

describe("a made thing's card", () => {
  test('names the thing by its title and opens it beside the chat, never its text', async () => {
    wire(() => HEAD);
    const opened: string[] = [];
    const v = render(
      <OpenThingCtx value={(href) => opened.push(href)}>
        <MadeRow row={ROW} />
      </OpenThingCtx>,
    );
    await settle();
    v.getByText('Berth plan for the winter');
    fireEvent.click(v.getByRole('button', { name: 'Open Berth plan for the winter beside the chat' }));
    fireEvent.click(v.getByText('Berth plan for the winter'));
    expect(opened).toEqual(['/w/harbor/berth-deck', '/w/harbor/berth-deck']);
    expect(v.getByRole('region', { name: 'Changed: Berth plan for the winter' })).toBeTruthy();
  });

  test('Undo brings back the version before the change, only while it is still the newest', async () => {
    const sent = wire(() => HEAD);
    const v = render(<MadeRow row={ROW} />);
    await settle();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: "Undo Sprout's change to Berth plan for the winter" })));
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/documents/d1/restore', method: 'POST', body: { version: '01JXA', expectedVersion: '01JXB' } });
    v.getByText(/Undone: its version before is back/);

    wire(() => ({ ...HEAD, headVersion: { id: '01JXZ', parent: '01JXB' } }));
    const later = render(<MadeRow row={{ ...ROW, id: 'made:c9:harbor/berth-deck' }} />);
    await settle();
    later.getByText(/Changed again since/);
    expect(later.queryByRole('button', { name: /Undo/ })).toBeNull();
  });

  test('a document is carried by its card, and a drop keeps it in the space and folder it lands on', async () => {
    wire(() => HEAD);
    const v = render(<MadeRow row={ROW} />);
    await settle();
    v.getByText('Berth plan for the winter');
    const data = new Map<string, string>();
    const dt = { setData: (k: string, val: string) => data.set(k, val), getData: (k: string) => data.get(k) ?? '', get types() { return [...data.keys()]; }, effectAllowed: 'none' } as unknown as DataTransfer;
    fireEvent.dragStart(v.getByRole('region'), { dataTransfer: dt });
    expect(data.has(THING_TYPE)).toBe(true);
    const thing = droppedThing(dt)!;
    expect(thing).toEqual({ address: 'harbor/berth-deck', title: 'Berth plan for the winter' });

    const sent = wire((url) => (url.endsWith('/move') ? { url: '/w/ada/berth-deck' } : url.endsWith('/folder') ? {} : HEAD));
    expect(await keepThing(thing, 'ada', 'f1')).toBe('/w/ada/berth-deck');
    expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
      ['GET', '/api/v1/workspaces/harbor/documents/berth-deck', undefined],
      ['POST', '/api/v1/documents/d1/move', { workspace: 'ada' }],
      ['PUT', '/api/v1/documents/d1/folder', { folderId: 'f1' }],
    ]);
    await expect(keepThing({ address: 'HAR-2001', title: 'Berths open at dawn' }, 'ada')).rejects.toThrow('stays where it is');
  });

  test("a file in the person's own store takes Undo from the versions its store keeps, and is carried to the chat's box as a mention", async () => {
    const FILE: Row = { kind: 'made', id: 'made:c3:files/DOC1', at: '2026-12-09T15:00:00.000Z', thing: { verb: 'saved', address: 'files/DOC1', version: '"{DOC1},2"', link: 'https://hub.example.com/files/DOC1' }, href: '/files/DOC1' };
    const sent = wire(() => ({ file: { name: 'Rollout.docx', version: '"{DOC1},2"' }, versions: [{ id: '2.0' }, { id: '1.0' }] }));
    const v = render(<MadeRow row={FILE} />);
    await settle();
    expect(sent[0]!.url).toBe('/api/v1/files/DOC1');
    const card = v.getByRole('region', { name: 'Changed: Rollout.docx' });
    const types: Record<string, string> = {};
    fireEvent.dragStart(card, { dataTransfer: { setData: (t: string, d: string) => void (types[t] = d) } });
    expect(Object.values(types)).toContain('@files/DOC1');
    expect(Object.keys(types)).not.toContain(THING_TYPE);
    await act(async () => void fireEvent.click(v.getByRole('button', { name: "Undo Sprout's change to Rollout.docx" })));
    await settle();
    expect(sent.at(-1)).toEqual({ url: '/api/v1/files/DOC1/restore', method: 'POST', body: { version: '1.0', expected: '"{DOC1},2"' } });
    v.getByText(/Undone: its version before is back/);
  });
});
