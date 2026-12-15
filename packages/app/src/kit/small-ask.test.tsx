import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { useRef } from 'react';
import { drawIn } from '../testing/frame.tsx';
import { Reply, wire, withWire } from '../testing/wire.ts';
import { SmallAsks } from './small-ask.tsx';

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

});
