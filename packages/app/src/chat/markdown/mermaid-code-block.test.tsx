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

  test('strips what a drawing must never carry', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'```mermaid\nflowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B\n  click A "https://quay.example/x"\n```'} />);
    const drawing = await drawn(container);
    expect(drawing.querySelector('a, img, image, foreignObject, script, style')).toBeNull();
    expect(drawing.innerHTML).not.toContain('onerror=');
    expect(drawing.innerHTML).not.toContain('href');
  });

});
