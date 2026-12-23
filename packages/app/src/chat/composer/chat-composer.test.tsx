import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation, Entry } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createDraftStore, type DraftStore } from './draft-store.ts';
import { isMac } from './dispatch.ts';
import { placeCaret, promptBox, promptPlaceholder, promptValue, typeInto } from '../testing/prompt-box.ts';

withDom();

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const said = (id: string, text: string): Entry => ({ kind: 'message', id, seq: 1, at: '2026-01-05T09:00:00.000Z', text });

function conversation(over: Partial<Conversation> = {}): Conversation {
  return { seq: 1, title: '', state: 'done', model: 'harbor-large', entries: [], turns: [], queue: [], todos: [], tasks: [], ...over };
}

const working = (over: Partial<Conversation> = {}): Conversation => conversation({ state: 'working', turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z' }], ...over });

interface Seen {
  sends: [string, boolean][];
  stops: number;
  forced: number;
}

function mount(over: { conversation?: Conversation; drafts?: DraftStore; draftKey?: string; refuse?: boolean; editingQueued?: boolean } = {}) {
  const seen: Seen = { sends: [], stops: 0, forced: 0 };
  const drafts = over.drafts ?? createDraftStore();
  const draw = (c: Conversation | undefined, key = over.draftKey ?? 'c1') => (
    <ChatComposer
      draftKey={key}
      conversation={c}
      configured
      roomy={false}
      onSend={(text, now) => {
        if (over.refuse) return false;
        seen.sends.push([text, now]);
        drafts.clear(key);
        return true;
      }}
      onStop={() => void seen.stops++}
      onForceStop={async () => void seen.forced++}
      drafts={drafts}
      editingQueued={over.editingQueued ?? false}
    />
  );
  const view = render(draw(over.conversation ?? conversation()));
  return { seen, drafts, redraw: (c: Conversation | undefined, key?: string) => view.rerender(draw(c, key)) };
}

const box = promptBox;
const type = typeInto;
const caret = placeCaret;
const key = (k: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}): boolean => fireEvent.keyDown(box(), { key: k, code: k, ...mods });
/** Command on a Mac, Control elsewhere. */
const mod = (): { metaKey: boolean } | { ctrlKey: boolean } => (isMac() ? { metaKey: true } : { ctrlKey: true });

describe('the message box', () => {
  test('Enter sends the words without the space around them, and Shift and Enter is a new line', async () => {
    const { seen } = mount();
    await type('  Draw the shop  ');
    // The box makes the new line itself.
    expect(key('Enter', { shiftKey: true })).toBe(false);
    expect(promptValue()).toBe('  Draw the shop  \n');
    expect(seen.sends).toEqual([]);
    expect(key('Enter')).toBe(false);
    expect(seen.sends).toEqual([['Draw the shop', false]]);
    expect(promptValue()).toBe('');
  });

  test('while Sprout answers, Enter queues, and Command or Control with Enter sends now', async () => {
    const { seen } = mount({ conversation: working() });
    expect(promptPlaceholder()).toBe('Ask a follow-up');
    await type('And the dock');
    key('Enter');
    await type('No, the quay');
    key('Enter', mod());
    expect(seen.sends).toEqual([
      ['And the dock', false],
      ['No, the quay', true],
    ]);
  });

  test('a message over the limit stays in the box with a notice that says by how much, until it is shortened', async () => {
    const { seen } = mount();
    await type('x'.repeat(MESSAGE_MAX_CHARS + 2));
    key('Enter');
    expect(seen.sends).toEqual([]);
    expect(page().getByRole('alert').textContent).toContain('Message is 2 characters over the 20,000-character limit');
    await type('x'.repeat(MESSAGE_MAX_CHARS + 1));
    expect(page().getByRole('alert').textContent).toContain('Message is 1 character over');
    await type('x');
    expect(page().queryByRole('alert')).toBeNull();
  });

  test('a send the page refuses leaves the words in the box', async () => {
    mount({ refuse: true });
    await type('Draw the shop');
    key('Enter');
    expect(promptValue()).toBe('Draw the shop');
  });

  test('each conversation keeps its own draft', async () => {
    const { redraw } = mount();
    await type('for one');
    redraw(conversation(), 'c2');
    expect(promptValue()).toBe('');
    await type('for two');
    redraw(conversation(), 'c1');
    expect(promptValue()).toBe('for one');
  });

  test('Arrow Up on the first line walks back through earlier messages, and Arrow Down walks forward to an empty box', async () => {
    mount({ conversation: conversation({ entries: [said('m1', 'first'), said('m2', 'second line one\nline two')] }) });
    expect(key('ArrowUp')).toBe(false);
    expect(promptValue()).toBe('second line one\nline two');
    await caret(0);
    key('ArrowUp');
    expect(promptValue()).toBe('first');
    await caret(0);
    // Nothing older: the arrow moves the caret as usual.
    expect(key('ArrowUp')).toBe(true);
    await caret(5);
    key('ArrowDown');
    expect(promptValue()).toBe('second line one\nline two');
    // Not on the last line yet: the caret moves down a line.
    await caret(0);
    expect(key('ArrowDown')).toBe(true);
    await caret(promptValue().length);
    key('ArrowDown');
    expect(promptValue()).toBe('');
  });

  test('with a queued message open, the box offers to update it and does not walk the history', async () => {
    const { seen } = mount({ conversation: working({ entries: [said('m1', 'first')] }), editingQueued: true });
    expect(page().getByRole('button', { name: 'Update queued message' })).toBeDefined();
    await caret(0);
    expect(key('ArrowUp')).toBe(true);
    expect(promptValue()).toBe('');
    await type('  indented\n  fragment  ');
    key('Enter');
    expect(seen.sends).toEqual([['  indented\n  fragment', false]]);
  });
});


describe('the card that sends the next message to the background', () => {
  const most = { usd: 20, steps: 400 };
  const draw = (can: readonly ('background' | 'files')[], card: { usd: number; steps: number } | undefined, onCard: (c: { usd: number; steps: number } | undefined) => void) => (
    <ChatComposer draftKey="c1" conversation={conversation()} configured roomy={false} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} hostPicker={{ hosts: [], host: 'sandbox', shared: { can } }} backgroundCard={{ most, card, onCard }} />
  );
  const trigger = (): HTMLElement | null => document.querySelector('[data-chat-background-card]');

  test('shows only where the conversation runs in a place that can do it, and offers up to what the hub allows', async () => {
    const view = render(draw(['files'], undefined, () => undefined));
    expect(trigger()).toBeNull();
    const cards: ({ usd: number; steps: number } | undefined)[] = [];
    view.rerender(draw(['background'], undefined, (c) => cards.push(c)));
    expect(trigger()?.textContent).toBe('Background');
    fireEvent.click(trigger()!);
    const money = await page().findByLabelText('Most it may spend, in US dollars');
    expect((money as HTMLInputElement).value).toBe('20');
    fireEvent.change(money, { target: { value: '3.5' } });
    fireEvent.change(page().getByLabelText('Most steps it may take'), { target: { value: '9000' } });
    fireEvent.click(page().getByText('Send it to the background'));
    // More than the hub allows is held to it.
    expect(cards).toEqual([{ usd: 3.5, steps: 400 }]);
    view.rerender(draw(['background'], { usd: 3.5, steps: 400 }, (c) => cards.push(c)));
    expect(trigger()?.textContent).toBe('$3.50 · 400 steps');
  });
});
