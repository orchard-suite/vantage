// upstream: t3code apps/web/src/components/chat/MarkdownCodeBlock.browser.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { Suspense } from 'react';
import { page, renderLoading, settle } from '../testing/page.ts';
import { MarkdownCodeBlock, SuspenseShikiCodeBlock } from './code-block.tsx';
import { getSyntaxHighlighterPromise } from './syntax-highlighting.ts';

withDom();

const copied: string[] = [];
beforeAll(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
});

/** The first load of the highlighter is slow, so no test's own wait pays for it. */
beforeAll(async () => void (await getSyntaxHighlighterPromise('typescript')), 30_000);

describe('a code block in an answer', () => {
  test("copies a fenced command without the fence's closing newline", async () => {
    render(
      <MarkdownCodeBlock code={'sudo pacman -S patchelf\n'} language="bash" fenceTitle={null}>
        <pre>
          <code>sudo pacman -S patchelf</code>
        </pre>
      </MarkdownCodeBlock>,
    );
    fireEvent.click(page().getByRole('button', { name: 'Copy code' }));
    await settle();
    expect(copied).toEqual(['sudo pacman -S patchelf']);
    expect(page().getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  test('names its language, or the file its fence names, and wraps long lines until told not to', () => {
    const { container, rerender } = render(
      <MarkdownCodeBlock code="ls" language="bash" fenceTitle={null}>
        <pre />
      </MarkdownCodeBlock>,
    );
    const frame = container.querySelector('.chat-markdown-codeblock')!;
    expect(frame.getAttribute('data-language')).toBe('bash');
    expect(frame.querySelector('.chat-markdown-codeblock-header')?.textContent).toBe('bash');
    expect(frame.getAttribute('data-wrap')).toBe('true');

    const wrap = page().getByRole('button', { name: 'Disable line wrap' });
    expect(wrap.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(wrap);
    expect(frame.getAttribute('data-wrap')).toBe('false');
    expect(page().getByRole('button', { name: 'Wrap lines' }).getAttribute('aria-pressed')).toBe('false');

    rerender(
      <MarkdownCodeBlock code="ls" language="bash" fenceTitle="scripts/run.sh">
        <pre />
      </MarkdownCodeBlock>,
    );
    expect(frame.querySelector('.chat-markdown-codeblock-header')?.textContent).toBe('scripts/run.sh');
  });

  test('colors its code once the grammar is in, and keeps a streamed block line by line', async () => {
    const draw = (code: string, isStreaming: boolean) => (
      <Suspense fallback={<pre data-testid="plain">{code}</pre>}>
        <SuspenseShikiCodeBlock className="language-typescript" code={code} isStreaming={isStreaming} />
      </Suspense>
    );
    const { container, rerender } = await renderLoading(draw('const a = 1;\nconst b', true));
    await settle();
    expect(container.querySelector('.chat-markdown-shiki pre.shiki')).toBeTruthy();
    const lines = () => [...container.querySelectorAll('.chat-markdown-shiki span.line')];
    expect(lines().map((line) => line.textContent)).toEqual(['const a = 1;', 'const b']);
    expect(container.querySelector('.chat-markdown-shiki span[style]')?.getAttribute('style')).toContain('--shiki-token-keyword');
    const first = lines()[0];

    rerender(draw('const a = 1;\nconst b = 2;\n', true));
    await settle();
    expect(lines().map((line) => line.textContent)).toEqual(['const a = 1;', 'const b = 2;', '']);
    // The finished line is the same element: nothing drew it again.
    expect(lines()[0]).toBe(first!);

    // Done streaming, the lines stay as they are, so a selection in them is not lost.
    rerender(draw('const a = 1;\nconst b = 2;\n', false));
    await settle();
    expect(lines()[0]).toBe(first!);
  });

  test('a language with no grammar draws as plain code', async () => {
    const { container } = await renderLoading(
      <Suspense fallback={null}>
        <SuspenseShikiCodeBlock className="language-no-such-language" code={'a < b\n'} isStreaming={false} />
      </Suspense>,
    );
    await settle();
    expect(container.querySelector('.chat-markdown-shiki pre')).toBeTruthy();
    expect(container.querySelector('.chat-markdown-shiki code')?.textContent).toBe('a < b\n');
  });
});
