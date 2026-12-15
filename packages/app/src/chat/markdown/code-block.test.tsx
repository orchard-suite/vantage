// upstream: t3code apps/web/src/components/chat/MarkdownCodeBlock.browser.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { page, settle } from '../testing/page.ts';
import { MarkdownCodeBlock } from './code-block.tsx';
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

});
