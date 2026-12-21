// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.citationDraft.browser.test.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { serializeQuote, withQuoteComment, type AnswerQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import type { Conversation } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { placeCaret, promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { findQuoteSourceAnchor } from '../quote/text-selection.ts';
import { ChatComposer, type ChatComposerHandle } from './chat-composer.tsx';
import { createDraftStore } from './draft-store.ts';

withDom();
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const quote: AnswerQuote = { version: 1, conversationId: 'c-1', messageId: 't1:0', text: 'hello', start: 0, end: 5, prefix: '', suffix: ' world' };
const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

function renderBox(sent: string[]) {
  const source = document.createElement('p');
  source.setAttribute('data-assistant-citation-source', quote.messageId);
  source.setAttribute('data-assistant-citation-conversation', quote.conversationId);
  source.textContent = 'hello world';
  const viewport = document.createElement('div');
  viewport.setAttribute('data-assistant-citation-viewport', '');
  viewport.append(source);
  document.body.append(viewport);
  const ref = createRef<ChatComposerHandle>();
  const drafts = createDraftStore();
  // The chat view clears a draft it sent, as T3's sending prompt does.
  const onSend = (text: string): boolean => {
    sent.push(text);
    drafts.clear('c-1');
    return true;
  };
  render(<ChatComposer ref={ref} draftKey="c-1" conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={onSend} onStop={() => undefined} onForceStop={async () => undefined} drafts={drafts} editingQueued={false} />);
  const anchor = findQuoteSourceAnchor(document, quote);
  if (!anchor) throw new Error('the quote source did not resolve');
  return { ref, anchor };
}

/** Lets the popover open, focus, and close as its frames run. */
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const comment = (): HTMLTextAreaElement => page().getByLabelText('Comment on selected text') as HTMLTextAreaElement;

/** The popover's first focus runs on a frame the test DOM never paints, so the comment takes focus as a click would give it. */
async function openComment(): Promise<void> {
  await settle();
  act(() => comment().focus());
  expect(document.activeElement).toBe(comment());
}

describe('a quote with its comment editor open', () => {
  test('keeps typing in the comment box once Cite opens it, not in the message box', async () => {
    const paint = globalThis.requestAnimationFrame;
    // The test DOM never paints, so frames run as timers: the message box's own focus frame must not win.
    globalThis.requestAnimationFrame = (run) => {
      setTimeout(() => run(performance.now()), 16);
      return 0;
    };
    try {
      const { ref, anchor } = renderBox([]);
      await act(async () => void ref.current?.citeQuote(quote, anchor));
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
      expect(document.activeElement).toBe(comment());
    } finally {
      globalThis.requestAnimationFrame = paint;
    }
  });

  test('clears the sent prompt when an empty comment sends it', async () => {
    const sent: string[] = [];
    const { ref, anchor } = renderBox(sent);
    await typeInto('See ');
    await act(async () => void ref.current?.citeQuote(quote, anchor));
    await openComment();
    await act(async () => void fireEvent.keyDown(comment(), { key: 'Enter', ctrlKey: true }));
    await settle();
    expect(page().queryByLabelText('Comment on selected text')).toBeNull();
    expect(document.activeElement).toBe(promptBox());
    expect(sent).toEqual([`See ${serializeQuote(quote)}`]);
    expect(promptValue()).toBe('');
  });

  test('keeps the following word whole when typing after a quote saved mid-text', async () => {
    const { ref, anchor } = renderBox([]);
    await typeInto('See world');
    await placeCaret('See '.length);
    await act(async () => void ref.current?.citeQuote(quote, anchor));
    await openComment();
    fireEvent.change(comment(), { target: { value: 'note' } });
    await act(async () => void fireEvent.keyDown(comment(), { key: 'Enter' }));
    await settle();
    expect(page().queryByLabelText('Comment on selected text')).toBeNull();
    act(() => void (promptBox() as TiptapEditorHTMLElement).editor?.commands.insertContent('x'));
    expect(promptValue()).toBe(`See ${serializeQuote(withQuoteComment(quote, 'note'))}x world`);
  });
});
