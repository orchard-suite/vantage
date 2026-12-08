// upstream: t3code apps/web/src/components/chat/CollapsedComposerPromptPreview.browser.test.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { serializeQuote } from '../../../../hub/src/sprout/quotes.ts';
import { CollapsedComposerPromptPreview } from './prompt-preview.tsx';

function quote(text: string, comment?: string): string {
  return serializeQuote({ version: 1, conversationId: 'c-1', messageId: 't1:0', text, start: 0, end: text.length, prefix: '', suffix: '', ...(comment === undefined ? {} : { comment }) });
}

withDom();
afterEach(cleanup);

test('shows hub mentions as chips', () => {
  const { container } = render(
    <div>
      <CollapsedComposerPromptPreview prompt={'Compare @SHOP-12 with @"harbor/Shop floor" please'} />
    </div>,
  );
  const chips = [...container.querySelectorAll('[data-slot="context-chip"]')];
  expect(chips.map((chip) => chip.textContent)).toEqual(['@SHOP-12', '@harbor/Shop floor']);
  expect(container.textContent).toBe('Compare @SHOP-12 with @harbor/Shop floor please');
  // The row is one tap target that opens the box, so chips stay inert.
  expect(container.querySelector('button, a, [tabindex]')).toBeNull();
});

test('shows quotes and mentions as chips, a quote with a comment by its comment', () => {
  const { container } = render(
    <div>
      <CollapsedComposerPromptPreview prompt={`${quote('Cache the parsed config.')} vs ${quote('Retry on 503.', 'Also on 429?')} per @SHOP-12 please`} />
    </div>,
  );
  const chips = [...container.querySelectorAll('[data-slot="context-chip"]')];
  expect(chips.map((chip) => chip.textContent)).toEqual(['Cache the parsed config.', 'Also on 429?', '@SHOP-12']);
  expect(chips.slice(0, 2).every((chip) => chip.querySelector('svg') !== null)).toBe(true);
  expect(container.textContent).toBe('Cache the parsed config. vs Also on 429? per @SHOP-12 please');
  expect(container.querySelector('button, a, [tabindex]')).toBeNull();
});
