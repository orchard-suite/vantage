import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { useRef } from 'react';
import { drawIn } from '../testing/frame.tsx';
import { Reply, wire, withWire } from '../testing/wire.ts';
import { placement, SmallAsks } from './small-ask.tsx';

withDom();
withWire();

function Editor() {
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <>
      <textarea ref={field} id="t" defaultValue={'# Day\n\norders go shop to db\n'} />
      <SmallAsks field={field} about="Journal" />
    </>
  );
}

const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('small asks on a passage', () => {
  test('a reword replaces the passage, a title goes above it, a summary below it', () => {
    const v = 'a\nbody\n';
    expect(placement(v, 2, 7, 'reword', 'Body.')).toEqual({ start: 2, end: 7, text: 'Body.\n' });
    expect(placement(v, 2, 7, 'title', 'The body')).toEqual({ start: 2, end: 2, text: '## The body\n\n' });
    expect(placement(v, 2, 6, 'summary', 'Short.')).toEqual({ start: 6, end: 6, text: '\n\nShort.\n' });
  });

  test('the answer goes in place, and Undo puts the text back as it was', async () => {
    const sent = wire(() => new Reply(200, { text: 'Orders flow from the shop to the database.', model: 'm' }));
    const { container } = drawIn(<Editor />);
    const t = container.querySelector('#t') as HTMLTextAreaElement;
    t.setSelectionRange(7, 28);
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Reword')!);
    await tick();
    expect(sent).toEqual([{ url: '/api/v1/ask', method: 'POST', body: { ask: 'reword', text: 'orders go shop to db\n', about: 'Journal' } }]);
    expect(t.value).toBe('# Day\n\nOrders flow from the shop to the database.\n');
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!);
    expect(t.value).toBe('# Day\n\norders go shop to db\n');
    expect(container.querySelector('button[title]')?.hasAttribute('disabled')).toBe(false);
  });

  test('with nothing selected, nothing is asked', async () => {
    const sent = wire(() => new Reply(200, { text: 'x' }));
    const { container } = drawIn(<Editor />);
    (container.querySelector('#t') as HTMLTextAreaElement).setSelectionRange(0, 0);
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Title')!);
    await tick();
    expect(sent).toEqual([]);
  });
});
