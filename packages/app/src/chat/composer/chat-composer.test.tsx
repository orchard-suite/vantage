import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { ConversationMode } from '../../../../hub/src/sprout/contract.ts';
import { MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation, Entry } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createDraftStore, type DraftStore } from './draft-store.ts';
import { placeCaret, promptBox, promptPlaceholder, promptValue, typeInto } from '../testing/prompt-box.ts';

withDom();

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const said = (id: string, text: string): Entry => ({ kind: 'message', id, seq: 1, at: '2026-01-05T09:00:00.000Z', text });

function conversation(over: Partial<Conversation> = {}): Conversation {
  return { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [], ...over };
}

const working = (over: Partial<Conversation> = {}): Conversation => conversation({ state: 'working', turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z' }], ...over });

interface Seen {
  sends: [string, boolean][];
  queueKeys: string[];
  stops: number;
  forced: number;
  modes: ConversationMode[];
}

function mount(over: { conversation?: Conversation; drafts?: DraftStore; draftKey?: string; refuse?: boolean; queueTakes?: boolean; editingQueued?: boolean } = {}) {
  const seen: Seen = { sends: [], queueKeys: [], stops: 0, forced: 0, modes: [] };
  const drafts = over.drafts ?? createDraftStore();
  const draw = (c: Conversation | undefined, key = over.draftKey ?? 'c1') => (
    <ChatComposer
      draftKey={key}
      conversation={c}
      configured
      roomy={false}
      mode={c?.mode ?? 'default'}
      onMode={(m) => void seen.modes.push(m)}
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
      onSteerQueued={(repeat) => (seen.queueKeys.push(`steer ${repeat}`), over.queueTakes ?? true)}
      onEditLatestQueued={(repeat) => (seen.queueKeys.push(`edit ${repeat}`), over.queueTakes ?? true)}
    />
  );
  const view = render(draw(over.conversation ?? conversation()));
  return { seen, drafts, redraw: (c: Conversation | undefined, key?: string) => view.rerender(draw(c, key)) };
}

const box = promptBox;
const type = typeInto;
const caret = placeCaret;
const key = (k: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}): boolean => fireEvent.keyDown(box(), { key: k, ...mods });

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
    key('Enter', { metaKey: true, ctrlKey: true });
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

  test('a draft of the person\'s own is never walked over', async () => {
    mount({ conversation: conversation({ entries: [said('m1', 'first')] }) });
    await type('my own words');
    await caret(0);
    expect(key('ArrowUp')).toBe(true);
    expect(promptValue()).toBe('my own words');
  });

  test('Stop says it is stopping, and ten seconds on offers Force stop', async () => {
    jest.useFakeTimers();
    const { seen, redraw } = mount({ conversation: working() });
    fireEvent.click(page().getByRole('button', { name: 'Stop generation' }));
    expect(seen.stops).toBe(1);
    expect(page().getByText('Stopping')).toBeDefined();
    act(() => void jest.advanceTimersByTime(10_000));
    expect(page().getByText('Sprout is not answering Stop')).toBeDefined();
    fireEvent.click(page().getByRole('button', { name: 'Force stop' }));
    expect(seen.forced).toBe(1);
    redraw(conversation({ turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z', ended: { at: '2026-01-05T09:01:00.000Z', outcome: 'stopped', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 60_000 } }] }));
    expect(page().queryByText('Sprout is not answering Stop')).toBeNull();
    expect(page().queryByText('Stopping')).toBeNull();
  });

  test('the plan toggle shows the mode and asks for the other one', async () => {
    const { seen, redraw } = mount();
    const toggle = (): HTMLButtonElement => page().getByRole('button', { name: /Plan/ }) as HTMLButtonElement;
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle());
    redraw(conversation({ mode: 'plan' }));
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle());
    expect(seen.modes).toEqual(['plan', 'default']);
  });

  test('Command or Control with Shift and Enter sends the first queued message, and never a new line in its place', async () => {
    const { seen } = mount({ conversation: working() });
    await type('And the dock');
    expect(key('Enter', { metaKey: true, ctrlKey: true, shiftKey: true })).toBe(false);
    expect(seen.queueKeys).toEqual(['steer false']);
    expect(seen.sends).toEqual([]);
    expect(promptValue()).toBe('And the dock');
  });

  test('the other way of sending, from an empty box while Sprout answers, sends the first queued message now', async () => {
    const { seen, redraw } = mount({ conversation: working() });
    expect(key('Enter', { metaKey: true, ctrlKey: true })).toBe(false);
    expect(seen.queueKeys).toEqual(['steer false']);
    // Plain Enter on an empty box sends nothing and steers nothing.
    key('Enter');
    redraw(conversation());
    key('Enter', { metaKey: true, ctrlKey: true });
    expect(seen.queueKeys).toEqual(['steer false']);
    expect(seen.sends).toEqual([]);
  });

  test('Alt and Arrow Up at the start of the box opens the last queued message', async () => {
    const { seen } = mount({ conversation: working() });
    await type('mine');
    await caret(2);
    expect(key('ArrowUp', { altKey: true })).toBe(true);
    await caret(0);
    expect(key('ArrowUp', { altKey: true })).toBe(false);
    expect(seen.queueKeys).toEqual(['edit false']);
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

// Ported from upstream's composerCommandKey prompt suggestion keys.
describe('the suggested next message', () => {
  const TOKENS = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
  const suggested = (): Conversation => conversation({ turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z', ended: { at: '2026-01-05T09:01:00.000Z', outcome: 'done', tokens: TOKENS, costUsd: 0, ms: 10 } }], suggestion: { turn: 't1', text: 'Run the checks', seq: 2 } });

  test.each(['Tab', 'ArrowRight'])('shows as the placeholder, and plain %s takes it without sending', async (k) => {
    const { seen } = mount({ conversation: suggested(), draftKey: `c-${k}` });
    expect(promptPlaceholder()).toBe('Run the checks');
    expect(key(k)).toBe(false);
    expect(promptValue()).toBe('Run the checks');
    expect(seen.sends).toEqual([]);
  });

  test('a modifier, or words already in the box, leave the key to the box', async () => {
    mount({ conversation: suggested(), draftKey: 'c-mods' });
    for (const mod of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey'] as const) expect(key('ArrowRight', { [mod]: true })).toBe(true);
    expect(promptValue()).toBe('');
    await type('my draft');
    expect(key('Tab')).toBe(true);
    expect(promptValue()).toBe('my draft');
  });

  test('Escape sets it aside, and the plain placeholder comes back', async () => {
    mount({ conversation: suggested(), draftKey: 'c-esc' });
    expect(key('Escape')).toBe(false);
    expect(promptPlaceholder()).toBe('Ask Sprout anything');
    expect(key('Tab')).toBe(true);
  });

  test('the Tab hint takes it on a click', async () => {
    mount({ conversation: suggested(), draftKey: 'c-hint' });
    fireEvent.click(page().getByRole('button', { name: 'Use suggested prompt' }));
    expect(promptValue()).toBe('Run the checks');
  });
});

