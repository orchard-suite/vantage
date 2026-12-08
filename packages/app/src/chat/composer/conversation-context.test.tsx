// upstream: t3code apps/web/src/lib/threadContextAttachment.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/components/chat/threadContextDrag.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { ATTACHMENTS_PER_MESSAGE } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation } from '../state/conversation.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { createAttachmentStore, type AttachmentStore } from './attachment-store.ts';
import { ChatComposer } from './chat-composer.tsx';
import { COMPOSER_CONVERSATION_DRAG_TYPE, conversationContextFile, conversationDragData, draggedConversation, importComposerThreadAttachment, remainingComposerAttachmentSlots } from './conversation-context.ts';
import { createDraftStore } from './draft-store.ts';

withDom();

describe('a conversation as a file', () => {
  test('keeps filenames stable per snapshot and distinct across conversations and updates', () => {
    const conversation = { id: 'same-conversation', title: 'Same / title: notes' };
    const first = conversationContextFile(conversation, '# Same');
    expect(conversationContextFile(conversation, '# Same').name).toBe(first.name);
    expect(conversationContextFile({ ...conversation, id: 'other' }, '# Same').name).not.toBe(first.name);
    expect(conversationContextFile(conversation, '# Same, and more').name).not.toBe(first.name);
    expect(first.name).toMatch(/^Same _ title_ notes-[a-f0-9]{16}\.md$/);
    expect(first.name.length).toBeLessThan(255);
    expect(first.type).toBe('text/markdown');
    expect(conversationContextFile({ id: 'x', title: '' }, '').name).toStartWith('Conversation-');
  });

  test('a drag carries a conversation under its own type, and any other drag carries none', () => {
    const data = new DataTransfer();
    data.setData(COMPOSER_CONVERSATION_DRAG_TYPE, conversationDragData({ id: 'c2', title: 'Shop prices' }));
    expect(draggedConversation(data)).toEqual({ id: 'c2', title: 'Shop prices' });
    const other = new DataTransfer();
    other.setData('text/uri-list', 'https://example.com');
    expect(draggedConversation(other)).toBeNull();
    const broken = new DataTransfer();
    broken.setData(COMPOSER_CONVERSATION_DRAG_TYPE, '{');
    expect(draggedConversation(broken)).toBeNull();
  });
});

describe('importing a conversation', () => {
  const base = (over: Partial<Parameters<typeof importComposerThreadAttachment>[0]> = {}) => {
    const attached: File[] = [];
    const input = {
      targetKey: 'c1',
      pendingImports: new Map<string, number>(),
      countReservedAttachments: () => 0,
      load: async () => new File(['x'], 'a.md'),
      isActive: () => true,
      attach: async (file: File) => (attached.push(file), true),
      onLimitReached: () => undefined,
      ...over,
    };
    return { input, attached };
  };

  test('holds a slot while it loads, and lets it go once attached', async () => {
    let release: (file: File) => void = () => undefined;
    const { input, attached } = base({ load: () => new Promise<File>((r) => (release = r)) });
    const done = importComposerThreadAttachment(input);
    expect(input.pendingImports.get('c1')).toBe(1);
    expect(remainingComposerAttachmentSlots(3, input.pendingImports.get('c1') ?? 0)).toBe(ATTACHMENTS_PER_MESSAGE - 4);
    release(new File(['x'], 'a.md'));
    await done;
    expect(input.pendingImports.size).toBe(0);
    expect(attached.map((f) => f.name)).toEqual(['a.md']);
  });

  test('a full message loads nothing, and a draft left while loading takes nothing', async () => {
    let full = 0;
    const a = base({ countReservedAttachments: () => ATTACHMENTS_PER_MESSAGE, onLimitReached: () => void full++ });
    await importComposerThreadAttachment(a.input);
    expect([full, a.attached.length]).toEqual([1, 0]);
    const b = base({ isActive: () => false });
    await importComposerThreadAttachment(b.input);
    expect([b.attached.length, b.input.pendingImports.size]).toEqual([0, 0]);
  });

  test('a load that fails lets its slot go', async () => {
    const { input } = base({ load: () => Promise.reject(new Error('gone')) });
    await expect(importComposerThreadAttachment(input)).rejects.toThrow('gone');
    expect(input.pendingImports.size).toBe(0);
  });
});

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

function dropped(id: string, title: string): DataTransfer {
  const data = new DataTransfer();
  data.setData(COMPOSER_CONVERSATION_DRAG_TYPE, conversationDragData({ id, title }));
  data.setData('text/uri-list', `/sprout/${id}`);
  return data;
}

async function drop(data: DataTransfer): Promise<void> {
  await act(async () => {
    fireEvent.drop(document.querySelector('[data-chat-composer-surface]')!, { dataTransfer: data });
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('a conversation dropped on the box', () => {
  const real = globalThis.fetch;
  beforeEach(() => {
    globalThis.fetch = (async () => new Response('# Shop prices\n', { status: 200, headers: { 'content-type': 'text/markdown' } })) as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = real;
  });
  const box = (files: AttachmentStore, draftKey: string) => (
    <ToastProvider>
      <ChatComposer draftKey={draftKey} conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={drafts} files={files} />
    </ToastProvider>
  );
  const drafts = createDraftStore();

  test('comes in as its transcript, and the link never lands as words', async () => {
    const files = createAttachmentStore();
    render(box(files, 'c1'));
    await drop(dropped('c2', 'Shop prices'));
    const [file] = files.files('c1');
    expect(file?.file.name).toMatch(/^Shop prices-[0-9a-f]{16}\.md$/);
    expect(await file?.file.text()).toBe('# Shop prices\n');
    expect(drafts.read('c1').prompt).toBe('');
  });

  test("drops into the last rendered conversation's draft when the box is reused", async () => {
    const files = createAttachmentStore();
    const view = render(box(files, 'c1'));
    view.rerender(box(files, 'c3'));
    await drop(dropped('c2', 'Shop prices'));
    expect(files.files('c3')).toHaveLength(1);
    expect(files.files('c1')).toEqual([]);
  });
});
