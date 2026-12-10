// upstream: t3code apps/web/src/components/chat/AssistantCitationChip.browser.test.tsx@dc31290b8dd3e173eb221723c46d6f9b8328d9f1
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { serializeQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { page } from '../testing/page.ts';
import { QuoteChip, QuoteEmbed } from './quote-chip.tsx';
import type { QuoteSourceAnchor } from './text-selection.ts';

withDom();
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const quote: Quote = { version: 1, conversationId: 'conversation', messageId: 'source', text: 'hello', start: 0, end: 5, prefix: '', suffix: '' };

function setup(): QuoteSourceAnchor {
  const viewport = document.body.appendChild(document.createElement('div'));
  const source = viewport.appendChild(document.createElement('p'));
  source.textContent = 'hello';
  source.dataset['assistantCitationSource'] = 'source';
  source.dataset['assistantCitationConversation'] = 'conversation';
  const range = document.createRange();
  range.selectNodeContents(source);
  return { source, range, viewport };
}

function mount(sourceAnchor: QuoteSourceAnchor | undefined, onSave: (comment: string) => boolean) {
  function Composer() {
    const [open, setOpen] = useState(true);
    return <QuoteChip quote={quote} commentEditor={{ open, sourceAnchor, onOpenChange: setOpen, onSave }} />;
  }
  return render(
    <>
      <Composer />
      <button type="button">Outside</button>
    </>,
  );
}

const textarea = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Comment on selected text"]');

describe('quote comment source disappearance', () => {
  test('keeps a draft open and unsaved when the quoted answer goes mid-typing', async () => {
    const anchor = setup();
    const onSave = mock((_comment: string) => true);
    mount(anchor, onSave);
    fireEvent.change(textarea()!, { target: { value: "if it's a good bug rep" } });
    await act(async () => anchor.viewport.remove());
    expect(onSave).not.toHaveBeenCalled();
    expect(textarea()?.value).toBe("if it's a good bug rep");
    fireEvent.change(textarea()!, { target: { value: "if it's a good bug report" } });
    fireEvent.click(page().getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("if it's a good bug report");
  });
});

describe('quote comment Enter shortcuts', () => {
  test('does not save on Alt+Enter or Ctrl+Alt+Enter', () => {
    const onSave = mock((_comment: string) => true);
    mount(setup(), onSave);
    fireEvent.change(textarea()!, { target: { value: 'draft' } });
    fireEvent.keyDown(textarea()!, { key: 'Enter', altKey: true });
    fireEvent.keyDown(textarea()!, { key: 'Enter', altKey: true, ctrlKey: true });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea()!, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('draft');
  });
});

describe('quote comment discard', () => {
  test('asks before Escape or Cancel throws away a typed comment', async () => {
    const onSave = mock((_comment: string) => true);
    mount(setup(), onSave);
    fireEvent.change(textarea()!, { target: { value: 'Check the second source' } });
    textarea()!.focus();
    textarea()!.setSelectionRange(2, 8);
    fireEvent.keyDown(textarea()!, { key: 'Escape' });
    expect(textarea()?.value).toBe('Check the second source');
    expect(document.activeElement?.textContent).toBe('Keep editing');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(textarea());
    expect([textarea()!.selectionStart, textarea()!.selectionEnd]).toEqual([2, 8]);
    fireEvent.click(page().getByRole('button', { name: 'Cancel' }));
    fireEvent.click(page().getByRole('button', { name: 'Keep editing' }));
    expect(document.activeElement).toBe(textarea());
    fireEvent.click(page().getByRole('button', { name: 'Cancel' }));
    await act(async () => fireEvent.click(page().getByRole('button', { name: 'Discard' })));
    expect(textarea()).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('a quote in a sent message', () => {
  test('shows the quoted words in their context and the comment after, and leads to the source', () => {
    const commented: Quote = { ...quote, text: 'the cache warms', prefix: 'On start ', suffix: ' again.', comment: 'Why twice?' };
    render(<QuoteEmbed quote={commented} leading trailing />);
    const link = page().getByRole('link', { name: 'Go to quoted answer: the cache warms' });
    expect(link.getAttribute('href')).toStartWith('/sprout/conversation#assistant-citation=');
    expect(link.querySelector('mark')?.textContent).toBe('the cache warms');
    expect(link.textContent).toBe('…On start the cache warms again.…');
    expect(page().getByText('Why twice?')).toBeTruthy();
    expect(link.closest('[data-markdown-copy]')?.parentElement?.getAttribute('data-markdown-copy')).toBe(serializeQuote(commented));
  });
});
