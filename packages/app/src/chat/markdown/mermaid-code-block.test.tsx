import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { page, renderLoading, settle } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';
import { getSyntaxHighlighterPromise } from './syntax-highlighting.ts';

withDom();

/** The first load of the highlighter is slow, so no test's own wait pays for it. */
beforeAll(async () => void (await getSyntaxHighlighterPromise('mermaid')), 30_000);

/** A press that swaps the drawing for its source waits on the source's colors, so it is drawn inside an awaited `act`. */
const press = (name: string): Promise<void> => act(async () => void fireEvent.click(page().getByRole('button', { name })));

const FLOW = '```mermaid\nflowchart LR\n  Counter[Front counter] --> Kitchen\n  Kitchen --> Till\n```';

/**
 * The drawing, once the renderer and the flowchart's own part have loaded.
 * The test DOM's parser drops the `<svg>` wrapper from what the sanitizer
 * returns, so a test reads the shapes, not the picture's root.
 */
const drawn = async (container: HTMLElement): Promise<HTMLElement> => {
  for (let tries = 0; tries < 40; tries += 1) {
    const drawing = container.querySelector<HTMLElement>('.chat-markdown-mermaid [role="img"], .chat-markdown-mermaid button[aria-label="Expand diagram"]');
    if (drawing?.querySelector('.pele-edges')) return drawing;
    await settle(50);
  }
  throw new Error('the diagram was never drawn');
};

describe('a mermaid block in an answer', () => {
  test('draws as a diagram with its labels, and copies as its source', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={FLOW} />);
    const drawing = await drawn(container);
    expect(drawing.textContent).toContain('Front counter');
    expect(drawing.textContent).toContain('Till');

    const block = container.querySelector('[data-markdown-mermaid]')!;
    expect(block.getAttribute('data-markdown-copy')).toBe('```mermaid\nflowchart LR\n  Counter[Front counter] --> Kitchen\n  Kitchen --> Till\n```\n\n');
    // A drawing has no lines to wrap.
    expect(page().queryByRole('button', { name: 'Disable line wrap' })).toBeNull();
    // In the conversation, the drawing is a button that opens it large.
    expect(page().getByRole('button', { name: 'Expand diagram' })).toBeTruthy();
  });

  test('opens large as a picture', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={FLOW} />);
    const drawing = await drawn(container);
    // The test DOM's parser drops the drawing's own <svg>; the picture opened large is read from it.
    if (!drawing.querySelector('svg')) drawing.querySelector('span')?.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    await press('Expand diagram');
    expect(page().getByRole('dialog').textContent).toContain('Mermaid diagram');
    expect(page().getByRole('dialog').querySelector('img')?.getAttribute('src')).toStartWith('blob:');
  });

  test('shows its source at the press of a button, and the diagram again at the next', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={FLOW} />);
    await drawn(container);

    await press('Show code');
    await settle();
    expect(container.querySelector('.chat-markdown-mermaid')).toBeNull();
    expect(container.querySelector('.chat-markdown-codeblock')?.getAttribute('data-language')).toBe('mermaid');
    expect(container.querySelector('.chat-markdown-codeblock pre')?.textContent).toContain('flowchart LR');

    await press('Show diagram');
    await drawn(container);
  });

  test('stays source while it initiatives, with no button to draw it', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'```mermaid\nflowchart LR\n  Counter --> Kit'} isStreaming streamingId="mermaid-loading" />);
    await settle(100);
    expect(container.querySelector('.chat-markdown-mermaid')).toBeNull();
    expect(container.querySelector('.chat-markdown-codeblock pre')?.textContent).toContain('Counter --> Kit');
    expect(page().queryByRole('button', { name: 'Show code' })).toBeNull();
    expect(page().queryByRole('button', { name: 'Show diagram' })).toBeNull();
  });

  test('says why a block cannot be drawn, over its source', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'```mermaid\nflowchart LR\n  A[open --> B\n```'} />);
    for (let tries = 0; tries < 40 && !container.textContent?.includes('Unable to draw diagram'); tries += 1) await settle(50);
    expect(container.textContent).toContain('Unable to draw diagram');
    expect(container.querySelector('.chat-markdown-mermaid pre')?.textContent).toContain('A[open --> B');
  });

  test('strips what a drawing must never carry', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'```mermaid\nflowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B\n  click A "https://quay.example/x"\n```'} />);
    const drawing = await drawn(container);
    expect(drawing.querySelector('a, img, image, foreignObject, script, style')).toBeNull();
    expect(drawing.innerHTML).not.toContain('onerror=');
    expect(drawing.innerHTML).not.toContain('href');
  });

  test('sets a label written between dollar marks as math', async () => {
    // The test DOM lays nothing out, so the formula's measured size is stood in: the renderer leaves a label with no size as its source.
    const measure = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return this.localName === 'math' ? new DOMRect(0, 0, 24, 18) : measure.call(this);
    };
    const { container } = await renderLoading(<ChatMarkdown text={'```mermaid\nflowchart LR\n  A["$$x^2$$"] --> B[Sum]\n```'} />);
    const drawing = await drawn(container).finally(() => {
      Element.prototype.getBoundingClientRect = measure;
    });
    expect(drawing.querySelector('math msup')).not.toBeNull();
    expect(drawing.textContent).not.toContain('$$');
    expect(drawing.querySelector('a, img, image, script, style, annotation')).toBeNull();
  });
});
