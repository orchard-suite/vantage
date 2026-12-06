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

/** After this, a formula shown as its source is one the typesetter could not set, not one still waiting for it. */
const typesetterLoaded = async (): Promise<void> => {
  const { container, unmount } = await renderLoading(<ChatMarkdown text="$x$" />);
  await drawn(container, 1);
  unmount();
};

describe('math in an answer', () => {
  test('a formula in a line draws as math, and money beside it stays as it is written', async () => {
    const { container } = await renderLoading(<ChatMarkdown text="It costs $5 and $10, and $x^2 + y^2$ is the sum." />);
    const [formula] = await drawn(container, 1);
    expect(formula!.getAttribute('data-markdown-math')).toBe('inline');
    expect(formula!.querySelector('.katex-html')).not.toBeNull();
    // A screen reader reads the formula from its MathML.
    expect(formula!.querySelector('math msup')).not.toBeNull();
    expect(container.querySelector('p')!.textContent).toStartWith('It costs $5 and $10, and ');
    expect(container.querySelector('p')!.textContent).toEndWith(' is the sum.');
  });

  test('a formula set apart draws as a block between the paragraphs', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'The roots are\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n\nfor any quadratic.'} />);
    const [formula] = await drawn(container, 1);
    expect(formula!.getAttribute('data-markdown-math')).toBe('display');
    expect(formula!.parentElement).toBe(container.querySelector('.chat-markdown'));
    expect(formula!.querySelector('math mfrac')).not.toBeNull();
    expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['The roots are', 'for any quadratic.']);
  });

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

  test('TeX the typesetter cannot set reads as its source', async () => {
    await typesetterLoaded();
    const { container } = await renderLoading(<ChatMarkdown text={'Half done: \\(\\frac{a}{b\\) and $\\nosuchcommand{x}$.'} />);
    await settle(0);
    const formulas = formulasOf(container);
    expect(formulas.map((formula) => formula.textContent)).toEqual(['\\(\\frac{a}{b\\)', '\\(\\nosuchcommand{x}\\)']);
    expect(formulas.every((formula) => formula.hasAttribute('data-markdown-math-source'))).toBe(true);
    expect(container.querySelector('.katex-html')).toBeNull();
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

  test('a formula in a table cell draws, and its pipes do not cut the row', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'| Name | Value |\n| --- | --- |\n| size | $|x| + |y|$ |'} />);
    const [formula] = await drawn(container, 1);
    expect([...container.querySelectorAll('tr')].map((row) => row.children.length)).toEqual([2, 2]);
    expect(formula!.closest('td')).not.toBeNull();
    expect(formula!.getAttribute('data-markdown-copy')).toBe('\\(|x| + |y|\\)');
  });

  test('a formula still being written reads as its source until it closes', async () => {
    const { container, rerender } = await renderLoading(<ChatMarkdown text="The sum is $x^2 + " isStreaming />);
    expect(container.querySelector('[data-markdown-math]')).toBeNull();
    expect(container.textContent).toBe('The sum is $x^2 +');
    rerender(<ChatMarkdown text="The sum is $x^2 + y^2$." isStreaming />);
    await drawn(container, 1);
    expect(container.textContent).not.toContain('$');
  });
});
