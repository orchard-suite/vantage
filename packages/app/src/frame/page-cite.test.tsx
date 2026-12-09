/** A passage of a page handed to Sprout, and found again from its chip (VANW-357). */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { parseQuoteHref, type PageQuote } from '../../../hub/src/sprout/quotes.ts';
import { quoteAddress, quoteHash, useQuoteChanged } from '../chat/quote/quote-link.ts';
import { DockStore } from './dock-store.ts';
import type { PageAt } from './dock.tsx';
import { MARK_HIGHLIGHT } from './page-acts.ts';
import { PageCite, usePageQuoteReveal } from './page-cite.tsx';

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

const frames = () => act(() => new Promise<void>((r) => setTimeout(() => requestAnimationFrame(() => r()), 5)));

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
  test("a selection offers Ask Sprout; its note goes with the quote into the dock's open conversation", async () => {
    const main = drawBody();
    const dock = new DockStore({ getItem: () => null, setItem: () => undefined } as unknown as Storage);
    const v = render(<PageCite page={PAGE} from={dock} />);
    select(main.querySelector('p')!, 'berth four');
    await frames();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Ask Sprout about the selection' })));
    const note = v.getByRole('textbox', { name: 'Comment on selected text' });
    fireEvent.change(note, { target: { value: 'Is this still true in winter?' } });
    await act(async () => void fireEvent.keyDown(note, { key: 'Enter' }));
    expect(dock.get().open).toBe(true);
    const [handed] = dock.takeHanded();
    const quote = parseQuoteHref(/\((sprout-quote:[^)]+)\)/.exec(handed ?? '')![1]!) as PageQuote;
    expect(quote).toMatchObject({ page: '/w/harbor/work/HAR-12', title: 'Fix the dock lights', address: 'HAR-12', text: 'berth four', comment: 'Is this still true in winter?' });
    expect(quote.prefix.endsWith('The lights on ')).toBe(true);
  });

  test("a part's own address names the quote", async () => {
    const main = drawBody();
    const dock = new DockStore({ getItem: () => null, setItem: () => undefined } as unknown as Storage);
    const v = render(<PageCite page={PAGE} from={dock} />);
    select(main.querySelectorAll('p')[1]!, 'checked the timer');
    await frames();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Ask Sprout about the selection' })));
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Save' })));
    const quote = parseQuoteHref(/\((sprout-quote:[^)]+)\)/.exec(dock.takeHanded()[0] ?? '')![1]!) as PageQuote;
    expect(quote.address).toBe('HAR-12#notes');
  });
});

const QUOTE: PageQuote = { version: 1, page: '/w/harbor/work/HAR-12', title: 'Fix the dock lights', address: 'HAR-12', text: 'berth four', start: 34, end: 44, prefix: 'The lights on ', suffix: ' turn on at dusk.' };

describe("a quote's chip leads back to its passage", () => {
  test('to the page it came from, where the words light up', async () => {
    expect(quoteAddress(QUOTE)).toBe(`/w/harbor/work/HAR-12#${quoteHash(QUOTE)}`);
    drawBody();
    const lit: string[] = [];
    const real = { css: Object.getOwnPropertyDescriptor(globalThis, 'CSS'), highlight: Object.getOwnPropertyDescriptor(globalThis, 'Highlight') };
    Object.defineProperty(globalThis, 'CSS', { configurable: true, writable: true, value: { highlights: { set: (n: string) => lit.push(n), delete: () => undefined } } });
    Object.defineProperty(globalThis, 'Highlight', { configurable: true, writable: true, value: class {} });
    try {
      history.replaceState(null, '', quoteAddress(QUOTE));
      const said: string[] = [];
      renderHook(() => usePageQuoteReveal(PAGE, false, (w) => said.push(w)));
      await frames();
      expect(lit).toEqual([MARK_HIGHLIGHT]);
      expect(said).toEqual([]);
    } finally {
      for (const [name, d] of [['CSS', real.css], ['Highlight', real.highlight]] as const) {
        if (d) Object.defineProperty(globalThis, name, d);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  test('words that are gone mark the quote changed, its chip says so, and the page says it in words', async () => {
    drawBody();
    const gone: PageQuote = { ...QUOTE, text: 'berth nine', prefix: 'The lights on ', suffix: ' go dark.' };
    history.replaceState(null, '', quoteAddress(gone));
    const said: string[] = [];
    renderHook(() => usePageQuoteReveal(PAGE, false, (w) => said.push(w)));
    await frames();
    expect(said).toEqual(['The quoted passage changed since. Its chip shows what it said.']);
    expect(renderHook(() => useQuoteChanged(gone)).result.current).toBe(true);
    expect(renderHook(() => useQuoteChanged(QUOTE)).result.current).toBe(false);
  });
});
