// upstream: t3code apps/web/src/components/chat/useFocusComposerOnThreadOpen.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { useRef, useState } from 'react';
import { page } from '../testing/page.ts';
import { useFocusComposerOnThreadOpen } from './use-focus-on-open.ts';

withDom();
afterEach(cleanup);

function ThreadProbe(props: { threadKey: string }) {
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useFocusComposerOnThreadOpen(props.threadKey, root, true, () => composerRef.current?.focus());
  return (
    <div ref={setRoot}>
      <input aria-label="Conversation title" />
      <div data-chat-message-box="true">
        <textarea aria-label="Message" ref={composerRef} />
      </div>
    </div>
  );
}

test('opening a conversation puts the caret in the box', () => {
  render(<ThreadProbe threadKey="c1" />);
  expect(document.activeElement).toBe(page().getByRole('textbox', { name: 'Message' }));
});

// A title being renamed keeps its field when another conversation opens.
test('a field the person types in elsewhere keeps its focus when another conversation opens', () => {
  const view = render(<ThreadProbe threadKey="c1" />);
  const rename = page().getByRole('textbox', { name: 'Conversation title' });
  rename.focus();
  view.rerender(<ThreadProbe threadKey="c2" />);
  expect(document.activeElement).toBe(rename);
});
