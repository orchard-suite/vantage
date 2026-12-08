import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, render } from '@testing-library/react';
import type { Queued } from '../state/conversation.ts';
import { createDraftStore, type DraftStore } from './draft-store.ts';
import { createQueuedEdits, queuedEditDraftKey, resolveQueuedEditExit, useQueuedEdit, type QueuedEditApi, type QueuedEditState } from './queued-edit.ts';

withDom();

afterEach(cleanup);

const queued = (id: string, text: string): Queued => ({ id, text, at: '2026-01-05T09:00:00.000Z' });
const QUEUE = [queued('q1', 'And the till')];

function setup(api: Partial<QueuedEditApi> = {}) {
  const drafts = createDraftStore();
  const edits = createQueuedEdits();
  const calls: string[] = [];
  const full: QueuedEditApi = {
    edit: async (id, text) => void calls.push(`edit ${id} ${text}`),
    now: async (id) => void calls.push(`now ${id}`),
    drop: async (id) => void calls.push(`drop ${id}`),
    ...api,
  };
  let hook: QueuedEditState | null = null;
  function Host({ conversation, queue }: { readonly conversation: string | null; readonly queue: readonly Queued[] | undefined }) {
    hook = useQueuedEdit({ conversation, queue, drafts, edits, api: full, focus: () => undefined });
    return null;
  }
  const view = render(<Host conversation="c1" queue={QUEUE} />);
  const at = (conversation: string | null, queue: readonly Queued[] | undefined = QUEUE) => view.rerender(<Host conversation={conversation} queue={queue} />);
  return { drafts, edits, calls, at, hook: () => hook! };
}

const beginChangedEdit = (state: ReturnType<typeof setup>) => {
  act(() => state.hook().begin({ id: 'q1', text: 'And the till' }));
  act(() => state.drafts.setPrompt(queuedEditDraftKey('c1', 'q1'), 'changed'));
};

describe('editing a queued message', () => {
  test('opens the message in a draft of its own, so the conversation keeps its own draft', () => {
    const s = setup();
    s.drafts.setPrompt('c1', 'my own words');
    act(() => s.hook().begin({ id: 'q1', text: 'And the till' }));
    expect(s.hook().editingId).toBe('q1');
    expect(s.hook().draftKey).toBe(queuedEditDraftKey('c1', 'q1'));
    expect(s.drafts.read(s.hook().draftKey).prompt).toBe('And the till');
    expect(s.drafts.read('c1').prompt).toBe('my own words');
  });

  test('saves the new words over the queued message and closes the edit', async () => {
    const s = setup();
    beginChangedEdit(s);
    await act(async () => void expect(await s.hook().save('changed', false)).toBe(true));
    expect(s.calls).toEqual(['edit q1 changed']);
    expect(s.hook().editingId).toBeNull();
    expect(s.drafts.read(queuedEditDraftKey('c1', 'q1')).prompt).toBe('');
  });

  test('the other way of sending saves it and sends it now', async () => {
    const s = setup();
    beginChangedEdit(s);
    await act(async () => void (await s.hook().save('changed', true)));
    expect(s.calls).toEqual(['edit q1 changed', 'now q1']);
  });

  test('a save the hub refuses keeps the edit open', async () => {
    const s = setup({ edit: () => Promise.reject(new Error('that message is already sent')) });
    beginChangedEdit(s);
    await act(async () => void expect(await s.hook().save('changed', false)).toBe(false));
    expect(s.hook().editingId).toBe('q1');
    expect(s.drafts.read(queuedEditDraftKey('c1', 'q1')).prompt).toBe('changed');
  });

  test('Cancel drops the edit and its words', () => {
    const s = setup();
    beginChangedEdit(s);
    act(() => s.hook().cancel());
    expect(s.hook().editingId).toBeNull();
    expect(s.drafts.read(queuedEditDraftKey('c1', 'q1')).prompt).toBe('');
  });

  test('keeps an open edit when the reader leaves the conversation and comes back', () => {
    const s = setup();
    beginChangedEdit(s);
    s.at('c2', []);
    expect(s.hook().editingId).toBeNull();
    s.at('c1');
    expect(s.hook().editingId).toBe('q1');
    expect(s.drafts.read(s.hook().draftKey).prompt).toBe('changed');
  });

  test('moves a changed edit into the conversation draft when its message leaves the queue', () => {
    const s = setup();
    beginChangedEdit(s);
    s.at('c1', []);
    expect(s.hook().editingId).toBeNull();
    expect(s.drafts.read('c1').prompt).toBe('changed');
  });

  test('does not write over a separate draft when its message leaves the queue', () => {
    const s = setup();
    s.drafts.setPrompt('c1', 'Separate draft');
    beginChangedEdit(s);
    s.at('c1', []);
    expect(s.drafts.read('c1').prompt).toBe('Separate draft');
    expect(s.drafts.read(queuedEditDraftKey('c1', 'q1')).prompt).toBe('');
  });

  test('does not copy a saved edit into the conversation draft when Sprout takes the message mid-save', async () => {
    let finish: () => void = () => undefined;
    const s = setup({ edit: () => new Promise<void>((resolve) => (finish = resolve)) });
    beginChangedEdit(s);
    let saved: Promise<boolean> = Promise.resolve(false);
    act(() => void (saved = s.hook().save('changed', false)));
    // The hub applied the edit and then started the message; the queue says so before the save's answer.
    s.at('c1', []);
    await act(async () => {
      finish();
      await saved;
    });
    expect(s.hook().editingId).toBeNull();
    expect(s.drafts.read('c1').prompt).toBe('');
  });
});

test('an unchanged edit just closes; a changed one is kept only where nothing else was written', () => {
  expect(resolveQueuedEditExit({ editChanged: false, threadDraftEmpty: true })).toBe('clean');
  expect(resolveQueuedEditExit({ editChanged: true, threadDraftEmpty: true })).toBe('kept');
  expect(resolveQueuedEditExit({ editChanged: true, threadDraftEmpty: false })).toBe('discarded');
});

