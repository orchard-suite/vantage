// upstream: t3code apps/web/src/components/chat/CollapsedComposerPromptPreview.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { CollapsedComposerPromptPreview } from './prompt-preview.tsx';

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
