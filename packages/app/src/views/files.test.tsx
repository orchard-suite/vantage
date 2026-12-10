/** A person's files beside the chat (VAN-5028 points 8, 9, and 12): found by name, shown, and carried into the chat. */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../chat/composer/mention-drag.ts';
import { mentionAddressOfHref } from '../chat/composer/menu-items.ts';
import { FilesView, FileView } from './files.tsx';

withDom();
withWire();

const ROLLOUT = { id: 'DOC1', address: 'files/DOC1', name: 'Rollout.docx', kind: 'word', version: '"{DOC1},2"', modified: '2026-12-02T10:00:00Z', open: 'https://files.example.com/DOC1' };

describe('finding a file', () => {
  test('lists what the store finds by name, each row opening its page and carried into the chat as its mention', async () => {
    const sent = wire(() => ({ files: [ROLLOUT, { id: 'PDF3', address: 'files/PDF3', name: 'Menu.pdf', version: 'x' }] }));
    const c = drawIn(<FilesView view={{ kind: 'files', q: 'roll' }} />).container;
    await settle();
    expect(sent[0]!.url).toBe('/api/v1/files?q=roll');
    const rows = [...c.querySelectorAll('.fl-row')];
    expect(rows.map((r) => [r.querySelector('b')?.textContent, r.querySelector('a')?.getAttribute('href')])).toEqual([
      ['Rollout.docx', '/files/DOC1'],
      ['Menu.pdf', '/files/PDF3'],
    ]);
    expect(rows[0]!.querySelector('.fl-meta span')?.textContent).toBe('Word');
    const types: Record<string, string> = {};
    fireEvent.dragStart(rows[0]!, { dataTransfer: { setData: (t: string, d: string) => void (types[t] = d) } });
    expect(types[COMPOSER_MENTION_DRAG_TYPE]).toBe('@files/DOC1');
    expect(mentionAddressOfHref('/files/DOC1')).toBe('files/DOC1');
  });

  test('says what the store said when it cannot look, and asks nothing with no words', async () => {
    wire(() => new Reply(409, { error: 'Your file store is not connected. Sign in from the chat first.' }));
    const c = drawIn(<FilesView view={{ kind: 'files', q: 'roll' }} />).container;
    await settle();
    expect(c.querySelector('.fl-said')?.textContent).toContain('not connected');
    const sent = wire(() => ({ files: [] }));
    drawIn(<FilesView view={{ kind: 'files', q: '' }} />);
    await settle();
    expect(sent).toEqual([]);
  });
});

describe('seeing a file', () => {
  test("shows the store's preview in a frame, with a way to open it in its app and to carry it into the chat", async () => {
    wire(() => ({ file: ROLLOUT, preview: 'https://preview.example.com/DOC1?key=one-time', pdf: '/api/v1/files/DOC1/pdf' }));
    const c = drawIn(<FileView view={{ kind: 'file', id: 'DOC1', address: 'files/DOC1' }} />).container;
    await settle();
    expect(c.querySelector('h1')?.textContent).toBe('Rollout.docx');
    expect(c.querySelector('iframe.fl-frame')?.getAttribute('src')).toBe('https://preview.example.com/DOC1?key=one-time');
    const open = [...c.querySelectorAll('a.btn')].find((a) => a.textContent === 'Open in its app')!;
    expect([open.getAttribute('href'), open.getAttribute('target')]).toEqual(['https://files.example.com/DOC1', '_blank']);
    expect(c.querySelector('.fl-carry')?.textContent).toBe('files/DOC1');
  });

  test('falls back to the PDF copy when the store gives no preview', async () => {
    wire(() => ({ file: ROLLOUT, pdf: '/api/v1/files/DOC1/pdf' }));
    const c = drawIn(<FileView view={{ kind: 'file', id: 'DOC1', address: 'files/DOC1' }} />).container;
    await settle();
    expect(c.querySelector('iframe')).toBeNull();
    expect(c.querySelector('object.fl-frame')?.getAttribute('data')).toBe('/api/v1/files/DOC1/pdf');
  });
});
