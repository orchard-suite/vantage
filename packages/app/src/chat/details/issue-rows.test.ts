// upstream: t3code thread.issues@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The items a conversation changed: the ones the hub's tools changed in a
 * call that finished, newest first, once each, and the item it was opened
 * from; never one it only read, or a call that failed.
 */
import { describe, expect, it } from 'bun:test';
import { emptyConversation, type Entry } from '../state/conversation.ts';
import { changedItems, itemHref, itemsQueryPath } from './issue-rows.tsx';

let seq = 0;
const tool = (name: string, input: unknown, error = false, ended = true): Entry => ({ id: `e${++seq}`, seq, at: '2026-01-05T09:00:00.000Z', kind: 'tool', turn: 't1', name, input, ...(ended ? { ended: { at: '2026-01-05T09:00:01.000Z', output: '', error } } : {}) });

describe('the items a conversation changed', () => {
  it('are the ones it changed in a finished call, newest first, then the one it was opened from', () => {
    const entries: Entry[] = [
      { id: 'a', seq: 0, at: '2026-01-05T08:59:00.000Z', kind: 'about', about: { href: 'https://hub.example.com/w/harbor/work/DOCK-3', title: 'Dock lights', text: '' } },
      tool('vantage_item', { actions: [{ item: 'DOCK-12', move: 'doing' }, { item: 'TILL-4', note: 'seen' }] }),
      tool('vantage_read', { address: 'DOCK-7' }),
      tool('vantage_patch', { address: 'shop/till', edits: [] }),
      tool('vantage_item', { actions: [{ item: 'LANT-2', move: 'done' }] }, true),
      tool('vantage_item', { item: 'LANT-3' }, false, false),
      tool('vantage_write', { address: 'TILL-4#notes' }),
    ];
    expect(changedItems({ ...emptyConversation(), entries })).toEqual([
      { key: 'TILL-4', about: false },
      { key: 'DOCK-12', about: false },
      { key: 'DOCK-3', about: true },
    ]);
  });

  it('reads the hub once for every key, and links each to its page', () => {
    expect(decodeURIComponent(itemsQueryPath(['DOCK-12', 'TILL-4'])).replaceAll('+', ' ')).toBe('/api/v1/items?query=key: DOCK-12,TILL-4&fields=key,title,state,class,workspace');
    expect(itemHref({ workspace: 'harbor', key: 'DOCK-12' })).toBe('/w/harbor/work/DOCK-12');
  });
});
