import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { renderLoading, settle } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';
import { chatMarkdownClipboardPayload } from './clipboard.ts';

withDom();

const formulasOf = (container: HTMLElement): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('[data-markdown-math]')];

/**
 * The formulas of an answer, once the typesetter has loaded and set each one.
 * The test DOM's parser drops the outermost element of what the guard
 * returns, so a test reads the drawing inside it, not its root.
 */
const drawn = async (container: HTMLElement, count: number): Promise<HTMLElement[]> => {
  for (let tries = 0; tries < 40; tries += 1) {
    const formulas = formulasOf(container);
    if (formulas.length === count && formulas.every((formula) => formula.querySelector('.katex-html'))) return formulas;
    await settle(50);
  }
  throw new Error('the formulas were never drawn');
};

describe('math in an answer', () => {

  test('a formula copies as its source, whichever part of it is selected', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'Energy is $E = mc^2$ here.\n\n\\[\na^2 + b^2 = c^2\n\\]'} />);
    const [inline, block] = await drawn(container, 2);
    expect(inline!.getAttribute('data-markdown-copy')).toBe('\\(E = mc^2\\)');
    expect(block!.getAttribute('data-markdown-copy')).toBe('\\[\na^2 + b^2 = c^2\n\\]\n\n');

    const glyph = inline!.querySelector('.katex-html .mord')!;
    const range = document.createRange();
    range.selectNodeContents(glyph);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(chatMarkdownClipboardPayload(selection)?.text).toBe('\\(E = mc^2\\)');
  });

  test('a formula cannot write a link, a picture, or an attribute of its own', async () => {
    const { container } = await renderLoading(
      <ChatMarkdown text={'\\(\\href{https://quay.example/x}{here}\\) and \\(\\includegraphics{https://quay.example/cat.png}\\) and \\(\\htmlData{x=1}{y}\\) and \\(\\text{<img src=x onerror=alert(1)>}\\)'} />,
    );
    const formulas = await drawn(container, 4);
    expect(container.querySelector('a, img, image, script, [data-x], [onerror], [href], [src]')).toBeNull();
    // A command that is switched off is drawn as its name, in the color of a fault.
    expect(formulas[0]!.querySelector('.katex-html')!.textContent).toContain('\\href');
    expect(formulas[0]!.querySelector('.katex-html [style*="--bad-ink"]')).not.toBeNull();
    // Words inside a formula are drawn as words, their spaces held unbroken.
    expect(formulas[3]!.querySelector('.katex-html')!.textContent!.replaceAll('\u00a0', ' ')).toContain('<img src=x onerror=alert(1)>');
  });

});
