import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import type { ConversationSummary, Send, SproutAttachment, SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { page, settle } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { events, fakeConversations } from '../testing/stream.ts';
import { createDraftStore } from '../composer/draft-store.ts';
import { createFreshSessionArms } from '../composer/fresh-session.ts';
import { createAttachmentStore } from '../composer/attachment-store.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { ChatView, type ChatApi } from './chat-view.tsx';

withDom();

/** Longer than a frame: what a store was sent is drawn by then. */
const FRAME = 40;

const summary = (over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id: 'c1', title: '', state: 'done', model: 'harbor-large', mode: 'default', createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z', seq: 0, ...over });

interface Hub extends ChatApi {
  readonly calls: string[];
  /** The zone each message was sent with. */
  readonly zones: (string | undefined)[];
  /** Set to refuse the next send with these words. */
  refuse: string | null;
  /** Holds every send until released. */
  hold: (() => void) | null;
}

function hub(): Hub {
  const calls: string[] = [];
  const zones: (string | undefined)[] = [];
  let made = 0;
  const h: Hub = {
    calls,
    zones,
    refuse: null,
    hold: null,
    start: async (model?: string) => {
      calls.push(model ? `start ${model}` : 'start');
      return summary({ id: `c${++made}` });
    },
    send: async (id: string, what: Send) => {
      calls.push(`${what.type} ${id}${what.type === 'rewind' ? ` ${what.message}` : ''}${what.type === 'send' ? ` ${what.text}${what.now ? ' now' : ''}${what.fresh ? ' fresh' : ''}${what.attachments?.length ? ` +${what.attachments.map((a) => a.name).join(',')}` : ''}` : what.type === 'effort' ? ` ${what.effort}` : ''}`);
      if (what.type === 'send') zones.push(what.zone);
      if (h.hold === null && h.refuse === null) return { id: 'm1' };
      await new Promise<void>((release) => (h.hold = release));
      if (h.refuse !== null) throw new Error(h.refuse);
      return { id: 'm1' };
    },
    attach: async (id: string, file: File) => {
      calls.push(`attach ${id} ${file.name}`);
      return { id: `${'a'.repeat(64)}.png`, name: file.name, mimeType: file.type, size: file.size };
    },
    file: async (id: string, attachment: SproutAttachment) => {
      calls.push(`file ${id} ${attachment.name}`);
      return new File(['# Orders'], attachment.name, { type: attachment.mimeType });
    },
    fork: async (id: string, turn: string) => {
      calls.push(`fork ${id} ${turn}`);
      if (h.hold !== null) await new Promise<void>((release) => (h.hold = release));
      return summary({ id: `c${++made}`, title: 'The shop fork' });
    },
    secret: async (id: string, ask: string, value: string) => void calls.push(`secret ${id} ${ask} ${value.length}`),
    rename: async (id: string, title: string) => void calls.push(`rename ${id} ${title}`),
    remove: async (id: string) => void calls.push(`remove ${id}`),
  };
  return h;
}

/** A hub that has not answered which models it offers. */
const unread = (): Promise<SproutModels> => new Promise(() => undefined);

function mount(over: { id?: string | null; summary?: ConversationSummary; configured?: boolean; models?: SproutModels } = {}) {
  const f = fakeConversations();
  const h = hub();
  const moves: string[] = [];
  const drafts = createDraftStore();
  const freshArms = createFreshSessionArms();
  const files = createAttachmentStore();
  const models = over.models;
  let id = over.id ?? null;
  const draw = () => (
    <ToastProvider>
      <ChatView
        conversationId={id}
        summary={over.summary}
        configured={over.configured ?? true}
        onOpen={(made) => {
          moves.push(`open ${made.id}`);
          id = made.id;
          view.rerender(draw());
        }}
        onNew={() => {
          moves.push('new');
          id = null;
          view.rerender(draw());
        }}
        onFork={(made) => {
          moves.push(`fork ${made.id}`);
          id = made.id;
          view.rerender(draw());
        }}
        api={h}
        from={f.conversations}
        drafts={drafts}
        files={files}
        freshArms={freshArms}
        readModels={models ? async () => models : unread}
      />
    </ToastProvider>
  );
  const view = render(draw());
  return {
    f,
    h,
    files,
    moves,
    show: (next: string | null) => {
      id = next;
      view.rerender(draw());
    },
  };
}

/** A message Sprout answered in a turn that ended where the session can go back to. */
const answered = (id: string, text: string, turn: string, point: string, attachments?: readonly SproutAttachment[]) =>
  [
    { kind: 'sent', id, text, ...(attachments ? { attachments } : {}) },
    { kind: 'turn.started', turn, model: 'harbor-large' },
    { kind: 'text', turn, block: 0, delta: `Done: ${text}.` },
    { kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, point },
    { kind: 'state', state: 'done' },
  ] as const;

const box = promptBox;
const type = typeInto;
const isNewChat = (): boolean => document.querySelector('[data-chat-composer-overlay]')?.getAttribute('data-new-chat') === 'true';

describe('the chat page', () => {
  test('the new chat is a heading over the message box, and it opens no stream', async () => {
    const { f } = mount();
    expect(page().getByRole('heading', { name: 'What should we work on?' })).not.toBeNull();
    expect(page().getByRole('heading', { name: 'New conversation' })).not.toBeNull();
    expect(isNewChat()).toBe(true);
    expect(f.sources).toHaveLength(0);
    expect((page().getByRole('button', { name: 'Submit message' }) as HTMLButtonElement).disabled).toBe(true);
  });

  test('a letter typed or text pasted on the page, with no field focused, goes into the message box', async () => {
    mount();
    await settle();
    const heading = page().getByRole('heading', { name: 'What should we work on?' });
    expect(fireEvent.keyDown(heading, { key: 'D' })).toBe(false);
    expect(promptValue()).toBe('D');
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'raw the shop');
    expect(fireEvent.paste(heading, { clipboardData })).toBe(false);
    expect(promptValue()).toBe('Draw the shop');
  });

  test('the first message starts a conversation, docks the box at once, and shows the words until the hub does', async () => {
    const { f, h, moves } = mount();
    h.hold = () => undefined;
    await type('Draw the shop');
    fireEvent.keyDown(box(), { key: 'Enter' });
    // At once: the words are in the conversation, the box is empty and docked.
    expect(isNewChat()).toBe(false);
    expect(promptValue()).toBe('');
    expect(page().getByText('Draw the shop')).not.toBeNull();
    expect(page().getByText('Sending')).not.toBeNull();
    await settle();
    expect(h.calls).toEqual(['start', 'send c1 Draw the shop']);
    // The message says which zone the device is in, so Sprout knows the person's day.
    expect(h.zones).toEqual([Intl.DateTimeFormat().resolvedOptions().timeZone]);
    expect(moves).toEqual(['open c1']);
    expect(isNewChat()).toBe(false);
    expect(f.sources.map((s) => s.url)).toEqual(['/api/sprout/conversations/c1/events']);

    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'text', turn: 't1', block: 0, delta: 'Drawing it now.' }]));
    await settle(FRAME);
    expect(page().getAllByText('Draw the shop')).toHaveLength(1);
    expect(page().queryByText('Sending')).toBeNull();
    expect(page().getByText('Drawing it now.')).not.toBeNull();

    // While the turn runs, an empty box offers Stop.
    fireEvent.click(page().getByRole('button', { name: 'Stop generation' }));
    await settle();
    expect(h.calls.at(-1)).toBe('stop c1');
  });

  test('a new chat set to plan first starts its conversation in plan mode, and a message sent now while Sprout answers says so', async () => {
    const { f, h } = mount();
    fireEvent.click(page().getByRole('button', { name: /Plan/ }));
    await type('Plan the shop');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await settle();
    expect(h.calls).toEqual(['start', 'mode c1', 'send c1 Plan the shop']);
    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Plan the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }]));
    await settle(FRAME);
    await type('No, the dock');
    fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true, metaKey: true });
    await settle();
    expect(h.calls.slice(3)).toEqual(['send c1 No, the dock now']);
  });

  test.each([false, true])('a refused send leaves the conversation and gives the words back, unless others were typed meanwhile (%p)', async (typedMeanwhile) => {
    const { h } = mount({ id: 'c1', summary: summary({ seq: 0 }) });
    h.refuse = 'Slow down: too many messages.';
    await type('Draw the shop');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(page().getByText('Sending')).not.toBeNull();
    if (typedMeanwhile) await type('And the dock');
    h.hold?.();
    await settle();
    expect(page().queryByText('Sending')).toBeNull();
    expect(promptValue()).toBe(typedMeanwhile ? 'And the dock' : 'Draw the shop');
    expect(page().getByText('The message was not sent')).not.toBeNull();
    expect(page().getByText('Slow down: too many messages.')).not.toBeNull();
  });

  test('a conversation draws from its stream, and going back to one draws it at once', async () => {
    const { f, show } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'titled', title: 'The shop' }, { kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'text', turn: 't1', block: 0, delta: 'Here it is.' }]));
    await settle(FRAME);
    expect(page().getByRole('button', { name: 'Conversation actions for The shop' })).not.toBeNull();
    expect(page().getByText('Here it is.')).not.toBeNull();
    expect(isNewChat()).toBe(false);

    show('c2');
    expect(page().queryByText('Here it is.')).toBeNull();
    show('c1');
    expect(page().getByText('Here it is.')).not.toBeNull();
    expect(f.sources.at(-1)?.url).toBe('/api/sprout/conversations/c1/events?after=3');
  });

  test('a turn that fails says why under what was asked, and a delete called off hands the keyboard back to the title', async () => {
    const { f } = mount({ id: 'c1' });
    f.last().sends(
      ...events([
        { kind: 'titled', title: 'The shop' },
        { kind: 'sent', id: 'm1', text: 'Draw the shop' },
        { kind: 'turn.started', turn: 't1', model: 'harbor-large' },
        { kind: 'turn.ended', turn: 't1', outcome: 'failed', model: 'harbor-large', tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, error: 'The model did not answer.' },
      ]),
    );
    await settle(FRAME);
    expect(page().getByRole('alert').textContent).toBe('The model did not answer.');

    fireEvent.click(page().getByRole('button', { name: 'Conversation actions for The shop' }));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'Delete' }));
    await settle(FRAME);
    fireEvent.click(page().getByRole('button', { name: 'Cancel' }));
    await settle(FRAME);
    expect(document.activeElement).toBe(page().getByRole('button', { name: 'Conversation actions for The shop' }));
  });

  test('a conversation the hub refuses says so and offers a new one', async () => {
    const { f, moves } = mount({ id: 'gone' });
    f.last().refuses();
    await settle(FRAME);
    expect(page().getByText('This conversation is not here')).not.toBeNull();
    expect(page().queryByRole('textbox', { name: 'Message Sprout' })).toBeNull();
    fireEvent.click(page().getByRole('button', { name: 'New conversation' }));
    expect(moves).toEqual(['new']);
    expect(page().getByRole('heading', { name: 'What should we work on?' })).not.toBeNull();
  });

  test('a picture pasted in the box sends with no words: it goes up first, and the message names it and shows it', async () => {
    const { h } = mount();
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'shop.png', { type: 'image/png' }));
    await act(async () => void fireEvent.paste(box(), { clipboardData }));
    expect(page().getByRole('button', { name: 'Remove shop.png' })).not.toBeNull();
    expect((page().getByRole('button', { name: 'Submit message' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(h.calls).toEqual(['start', 'attach c1 shop.png', 'send c1  +shop.png']));
    expect(page().queryByRole('button', { name: 'Remove shop.png' })).toBeNull();
    expect(page().getByRole('button', { name: 'Preview shop.png' })).not.toBeNull();
  });

  test('a send the hub refuses puts its files back in the box beside its words', async () => {
    const { h, files } = mount({ id: 'c1', summary: summary({ seq: 0 }) });
    h.refuse = 'no room';
    act(() => void files.add('c1', [new File(['# Orders'], 'notes.md', { type: 'text/markdown' })]));
    await type('Read this');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls).toEqual(['attach c1 notes.md', 'send c1 Read this +notes.md']);
    h.hold?.();
    await settle();
    expect(promptValue()).toBe('Read this');
    expect(files.files('c1').map((f) => f.file.name)).toEqual(['notes.md']);
  });

  test('deleting asks first, then removes the conversation and opens the new chat', async () => {
    const { f, h, moves } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'titled', title: 'The shop' }, { kind: 'sent', id: 'm1', text: 'Draw the shop' }]));
    await settle(FRAME);
    fireEvent.click(page().getByRole('button', { name: 'Conversation actions for The shop' }));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(page().getByRole('alertdialog')).not.toBeNull();
    expect(h.calls).toEqual([]);
    fireEvent.click(page().getByRole('button', { name: 'Delete' }));
    await settle();
    expect(h.calls).toEqual(['remove c1']);
    expect(moves).toEqual(['new']);
  });

  test('an acknowledged message stays gone after the hub drops its row', async () => {
    const { f } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the shop' }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }]));
    await settle(FRAME);
    await type('And the dock');
    fireEvent.keyDown(box(), { key: 'Enter' });
    // Sent while Sprout answers: it joins the queue, which says it is on its way.
    expect(page().getByRole('listitem', { name: 'Queued message 1 of 1, not sent' }).textContent).toContain('Saving');
    await settle();
    // The hub took it, and it waits for the turn at work.
    f.last().sends(...events([{ kind: 'queued', id: 'm1', text: 'And the dock' }], 4));
    await settle(FRAME);
    expect(page().queryByText('Saving')).toBeNull();
    expect(page().getByRole('listitem', { name: 'Queued message 1 of 1, not sent' })).not.toBeNull();
    expect(page().getAllByText('And the dock')).toHaveLength(1);

    f.last().sends(...events([{ kind: 'queue.dropped', id: 'm1' }], 5));
    await settle(FRAME);
    expect(page().queryByText('And the dock')).toBeNull();
    expect(page().queryByRole('region', { name: /queued/ })).toBeNull();
  });

  test('/clear arms a fresh session for the next message, which the notice can take back; on a new chat it only empties the box', async () => {
    const { f, h, show } = mount({ id: 'c1' });
    f.last().sends(...events([{ kind: 'sent', id: 'm0', text: 'Draw the shop' }, { kind: 'state', state: 'done' }]));
    await settle(FRAME);
    await type('/clear');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(promptValue()).toBe('');
    expect(page().getByText('Your next message starts a fresh session')).not.toBeNull();
    fireEvent.click(page().getByRole('button', { name: 'Keep the current session' }));
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();

    await type('/clear ');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await type('Start over');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await settle(FRAME);
    expect(h.calls).toEqual(['send c1 Start over fresh']);
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();

    // The conversation marks where the new session began.
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Start over', fresh: true }], 3));
    await settle(FRAME);
    expect(page().getByRole('separator', { name: 'New session' })).not.toBeNull();

    show(null);
    await type('/clear');
    fireEvent.keyDown(box(), { key: 'Enter' });
    await settle(FRAME);
    expect(promptValue()).toBe('');
    expect(h.calls).toEqual(['send c1 Start over fresh']);
    expect(page().queryByText('Your next message starts a fresh session')).toBeNull();
  });

  test('a turn the hub cut short offers Resume from an empty box, and the conversation marks where it went on', async () => {
    const { f, h } = mount({ id: 'c1' });
    const cut = { kind: 'turn.ended', turn: 't1', outcome: 'failed', model: 'harbor-large', tokens: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, error: 'The hub restarted too many times while this turn ran. Resume goes on with it.' } as const;
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, cut, { kind: 'state', state: 'failed' }]));
    await settle(FRAME);
    // A turn that ended by itself offers nothing to resume.
    expect(page().queryByRole('button', { name: 'Resume conversation' })).toBeNull();

    f.last().sends(...events([{ kind: 'sent', id: 'm2', text: 'Draw the dock' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }, { ...cut, turn: 't2', resumable: true }, { kind: 'state', state: 'failed' }], 5));
    await settle(FRAME);
    fireEvent.click(page().getByRole('button', { name: 'Resume conversation' }));
    await settle(FRAME);
    expect(h.calls).toEqual(['resume c1']);

    // Enter on the empty box resumes too, once the first press is answered.
    fireEvent.keyDown(box(), { key: 'Enter' });
    await settle(FRAME);
    expect(h.calls).toEqual(['resume c1', 'resume c1']);

    f.last().sends(...events([{ kind: 'sent', id: 'm3', text: 'Draw the dock', resumes: 't2' }, { kind: 'state', state: 'working' }], 9));
    await settle(FRAME);
    expect(page().getByRole('separator', { name: 'Resumed' })).not.toBeNull();
    expect(page().getAllByText('Draw the dock')).toHaveLength(1);
    expect(page().queryByRole('button', { name: 'Resume conversation' })).toBeNull();
  });

  test('Edit from here asks first, then goes back before the message and returns its words and files to the box', async () => {
    const { f, h, files } = mount({ id: 'c1' });
    const notes = { id: `${'b'.repeat(64)}.md`, name: 'notes.md', mimeType: 'text/markdown', size: 8 };
    f.last().sends(...events([...answered('m1', 'Draw the shop', 't1', 'p1'), ...answered('m2', 'Read the dock notes', 't2', 'p2', [notes])]));
    await settle(FRAME);
    const edits = page().getAllByRole('button', { name: 'Edit from here' });
    expect(edits).toHaveLength(2);
    fireEvent.click(edits[1]!);
    await settle();
    expect(page().getByRole('alertdialog')).not.toBeNull();
    expect(h.calls).toEqual([]);
    fireEvent.click(within(page().getByRole('alertdialog')).getByRole('button', { name: 'Edit from here' }));
    await settle(FRAME);
    expect(h.calls).toEqual(['file c1 notes.md', 'rewind c1 m2']);
    expect(promptValue()).toBe('Read the dock notes');
    expect(files.files('c1').map((file) => file.file.name)).toEqual(['notes.md']);
  });

  test('a fork opens when the person stays in its source conversation, and not once they left it', async () => {
    const { f, h, moves, show } = mount({ id: 'c1' });
    f.last().sends(...events([...answered('m1', 'Draw the shop', 't1', 'p1')]));
    await settle(FRAME);
    fireEvent.click(page().getByRole('button', { name: 'Fork from this response' }));
    await settle(FRAME);
    expect(h.calls).toEqual(['fork c1 t1']);
    expect(moves).toEqual(['fork c1']);

    show('c9');
    await settle(FRAME);
    show('c2');
    f.last().sends(...events([...answered('m1', 'Draw the till', 't1', 'p1')]));
    await settle(FRAME);
    h.hold = () => undefined;
    fireEvent.click(page().getByRole('button', { name: 'Fork from this response' }));
    await settle();
    show('c9');
    h.hold();
    await settle(FRAME);
    expect(h.calls).toEqual(['fork c1 t1', 'fork c2 t1']);
    expect(moves).toEqual(['fork c1']);
  });

  test('a dropped connection says so over the message box until it is back', async () => {
    const { f } = mount({ id: 'c1' });
    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }]));
    await settle(FRAME);
    expect(page().queryByRole('status')).toBeNull();
    f.last().drops();
    await settle(FRAME);
    expect(page().getByRole('status').textContent).toBe('The connection dropped. Trying again.');
    f.last().opens();
    await settle(FRAME);
    expect(page().queryByRole('status')).toBeNull();
  });

  test('a screen reader hears how a turn stands, and nothing of a conversation it only opened', async () => {
    // The hub says three events are held: until they are here, nothing is said.
    const { f } = mount({ id: 'c1', summary: summary({ seq: 3, state: 'working' }) });
    const heard = (): string | null | undefined => document.querySelector('[data-chat-announce="status"]')?.textContent;
    f.last().opens();
    f.last().sends(...events([{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }]));
    await settle(FRAME);
    expect(heard()).toBe('');
    f.last().sends(...events([{ kind: 'text', turn: 't1', block: 0, delta: 'Here it is.' }, { kind: 'turn.ended', turn: 't1', outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, ms: 900 }, { kind: 'state', state: 'done' }], 4));
    await settle(FRAME);
    expect(heard()).toBe('Done');
    // Only how the turn stands is said: the answer itself is not.
    expect(document.querySelector('[data-chat-announce="detail"]')?.textContent).toBe('');
  });

  test('Page Up and Page Down in the message box move the conversation, and with a modifier they are the box\'s own', () => {
    mount({ id: 'c1' });
    // A key the page took is one the browser no longer acts on.
    expect(fireEvent.keyDown(box(), { key: 'PageUp' })).toBe(false);
    expect(fireEvent.keyDown(box(), { key: 'PageDown' })).toBe(false);
    fireEvent.keyUp(box(), { key: 'PageDown' });
    expect(fireEvent.keyDown(box(), { key: 'PageUp', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(box(), { key: 'ArrowUp' })).toBe(true);
  });

  test('a hub with no model says so where the box would be, and sends nothing', async () => {
    const { h } = mount({ configured: false });
    expect(page().queryByRole('textbox', { name: 'Message Sprout' })).toBeNull();
    expect(page().getByText('Sprout has no model to talk to yet')).toBeDefined();
    expect(page().getByText('Whoever runs this hub can set one up.')).toBeDefined();
    expect(h.calls).toEqual([]);
  });

  test("a new chat's model and level go with its first message", async () => {
    const models: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: '', efforts: ['low', 'high'] }, { value: 'quay-fast', name: 'Quay Fast', description: '', efforts: ['low', 'high'] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };
    const { h } = mount({ models });
    await settle();
    fireEvent.click(page().getByRole('button', { name: 'Model: Harbor Large' }));
    await settle();
    fireEvent.click(page().getByRole('option', { name: 'Quay Fast' }));
    await settle();
    fireEvent.click(page().getByRole('radio', { name: 'High' }));
    await settle();
    expect(page().getByRole('button', { name: 'Model: Quay Fast, High thinking' })).toBeTruthy();
    expect(h.calls).toEqual([]);
    await type('Plan the move');
    fireEvent.click(page().getByRole('button', { name: 'Submit message' }));
    await settle();
    expect(h.calls.slice(0, 2)).toEqual(['start quay-fast', 'effort c1 high']);
  });

  test('a hub that cannot reach Claude says so over the box; Refresh asks again, and the notice goes once Claude answers', async () => {
    const down: SproutModels = { models: [], default: '', reach: { state: 'error', message: 'Credential refused', checkedAt: '2026-01-05T09:00:00.000Z' } };
    const up: SproutModels = { ...down, reach: { state: 'ready', checkedAt: '2026-01-05T09:01:00.000Z' } };
    const reads: boolean[] = [];
    const f = fakeConversations();
    render(
      <ToastProvider>
        <ChatView conversationId={null} configured onOpen={() => undefined} onNew={() => undefined} api={hub()} from={f.conversations} drafts={createDraftStore()} freshArms={createFreshSessionArms()} readModels={async (fresh) => (reads.push(fresh ?? false), fresh ? up : down)} />
      </ToastProvider>,
    );
    await settle();
    expect(page().getByText('Claude provider status')).toBeTruthy();
    expect(page().getByText('Credential refused')).toBeTruthy();
    fireEvent.click(page().getByRole('button', { name: 'Refresh Claude provider status' }));
    await settle();
    expect(reads).toEqual([false, true]);
    expect(page().queryByText('Claude provider status')).toBeNull();
  });
});
