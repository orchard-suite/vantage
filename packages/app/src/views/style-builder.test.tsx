import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire, type Sent } from '../testing/wire.ts';
import { StyleBuilder } from './style-builder.tsx';

withDom();
withWire();

const API = '/api/v1/styles/brand/acme';
const LOADED = { style: { colors: { canvas: '#ffffff', ink: '#111111' }, rules: ['One idea a slide'] }, version: 'v1', canEdit: true, editions: [{ edition: 2, publishedAt: '2026-12-01T10:00:00Z', note: 'Darker ink' }] };
const PREVIEW = { problems: [], contrast: [{ name: 'ink on canvas', ratio: 18.9, needs: 4.5, ok: true }, { name: 'muted on canvas', ratio: 2.1, needs: 4.5, ok: false }], sample: '<svg/>', decks: [{ address: 'harbor/review', slides: 6, problems: ['Slide 3: the title runs two lines'] }], more: 0 };

function hub(loaded: unknown = LOADED): Sent[] {
  return wire((url) => (url === `${API}/preview` ? PREVIEW : url === `${API}/publish` ? { edition: { edition: 3 }, decks: [] } : url === API ? loaded : {}));
}

const draw = () => drawIn(<StyleBuilder view={{ kind: 'style', address: 'brand/acme', title: 'Brand' }} />).container;

describe('the style builder', () => {
  test('reads the style, draws its preview, and says how each color reads', async () => {
    const sent = hub();
    const c = draw();
    await settle();
    await settle();
    expect(sent.map((s) => [s.method, s.url])).toEqual([
      ['GET', API],
      ['POST', `${API}/preview`],
    ]);
    expect((c.querySelector('#sb-colors-ink') as HTMLInputElement).value).toBe('#111111');
    expect(c.querySelector('.sb-meta')?.textContent).toBe('brand/acme Edition 2 published Steward');
    expect(c.querySelector('#sb-colors-ink')?.closest('.sb-color')?.querySelector('.sb-ratio')?.className).toBe('sb-ratio ok');
    expect(c.querySelector('#sb-colors-muted')?.closest('.sb-color')?.querySelector('.sb-ratio')?.textContent).toBe('2.10:1, needs 4.5:1');
    expect(c.querySelector('.sb-deck .pill')?.textContent).toBe('1 would not fit');
    expect(c.querySelector('.sb-eds li')?.textContent).toBe('Edition 2, 2026-12-01: Darker ink');
    expect((c.querySelector('textarea') as HTMLTextAreaElement).value).toBe('One idea a slide');
  });

  test('an edit is a draft until saved; save sends the style with the version it read; publish wants it saved first', async () => {
    const sent = hub({ ...LOADED, message: 'Saved the draft.\nThe preview is fresh.' });
    const c = draw();
    await settle();
    await settle();
    const button = (text: string): HTMLButtonElement => [...c.querySelectorAll('button')].find((b) => b.textContent === text)!;
    expect(button('Save draft').disabled).toBe(true);
    fireEvent.change(c.querySelector('#sb-line')!, { target: { value: 'Internal only' } });
    expect(c.querySelector('.sb-say')?.textContent).toBe('Not saved yet.');
    fireEvent.click(button('Publish edition'));
    expect(c.querySelector('.sb-say')?.textContent).toBe('Save the draft first; an edition is the saved draft.');
    const before = sent.length;
    fireEvent.click(button('Save draft'));
    await settle();
    await settle();
    expect(sent[before]).toEqual({ url: API, method: 'PUT', body: { style: { ...LOADED.style, frame: { line: 'Internal only' } }, files: {}, expectedVersion: 'v1' } });
    expect(c.querySelector('.sb-say')?.textContent).toBe('Saved the draft.');
  });

  test('a reader sees it read only, with no way to publish', async () => {
    hub({ ...LOADED, canEdit: false, editions: [] });
    const c = draw();
    await settle();
    await settle();
    expect(c.querySelector('.sb-meta .pill')?.textContent).toBe('Read only');
    expect((c.querySelector('#sb-family') as HTMLInputElement).disabled).toBe(true);
    expect([...c.querySelectorAll('legend')].map((l) => l.textContent)).not.toContain('Publish');
    expect(c.querySelector('.sb-eds li')?.textContent).toBe('None yet. Decks cannot name the style until it is published.');
  });
});
