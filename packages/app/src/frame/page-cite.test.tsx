/** A passage of a page handed to Sprout, and found again from its chip (VANW-357). */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseQuoteHref, type PageQuote } from '../../../hub/src/sprout/quotes.ts';
import { DockStore } from './dock-store.ts';
import type { PageAt } from './dock.tsx';
import { PageCite } from './page-cite.tsx';

withDom();
afterEach(() => {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

const PAGE: PageAt = { href: '/w/harbor/work/HAR-12', title: 'Fix the dock lights', decl: { things: [{ kind: 'item', title: 'Fix the dock lights', address: 'HAR-12' }], acts: ['go', 'mark'] } };

/** The page's body as the frame draws it: the item's description and a note, a part with its own address. */
function drawBody(): HTMLElement {
  const main = document.createElement('main');
  main.id = 'main';
  main.setAttribute('data-sprout-cite', '');
  main.innerHTML = '<h1>Fix the dock lights</h1><p>The lights on berth four turn on at dusk.</p><div data-sprout-cite="HAR-12#notes"><p>Ada checked the timer on Tuesday.</p></div>';
  document.body.append(main);
  return main;
}

const frames = () => act(() => new Promise<void>((r) => setTimeout(() => requestAnimationFrame(() => r()), 0)));

/** Selects the words in the element, as a reader's drag would. */
function select(el: Element, words: string): void {
  const text = el.firstChild as Text;
  const at = text.data.indexOf(words);
  const range = document.createRange();
  range.setStart(text, at);
  range.setEnd(text, at + words.length);
  const s = window.getSelection()!;
  s.removeAllRanges();
  s.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
}

describe('Ask Sprout on a passage of the page', () => {
  test("a selection offers Ask Sprout; its note goes with the quote to the chat on the page's thing, never the open one", async () => {
    const main = drawBody();
    const dock = new DockStore({ getItem: () => null, setItem: () => undefined } as unknown as Storage);
    const v = render(
      <QueryClientProvider client={new QueryClient()}>
        <PageCite page={PAGE} from={dock} />
      </QueryClientProvider>,
    );
    select(main.querySelector('p')!, 'berth four');
    await frames();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Ask Sprout about the selection' })));
    const note = v.getByRole('textbox', { name: 'Comment on selected text' });
    fireEvent.change(note, { target: { value: 'Is this still true in winter?' } });
    await act(async () => void fireEvent.keyDown(note, { key: 'Enter' }));
    expect(dock.get()).toMatchObject({ open: true, conversation: 'about:HAR-12' });
    const [handed] = dock.takeHanded();
    const quote = parseQuoteHref(/\((sprout-quote:[^)]+)\)/.exec(handed ?? '')![1]!) as PageQuote;
    expect(quote).toMatchObject({ page: '/w/harbor/work/HAR-12', title: 'Fix the dock lights', address: 'HAR-12', text: 'berth four', comment: 'Is this still true in winter?' });
    expect(quote.prefix.endsWith('The lights on ')).toBe(true);
  });

});

