// upstream: t3code apps/web/src/components/chat/useComposerAttachmentIntake.browser.test.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { settle, wire, withWire } from '../../testing/wire.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { createAttachmentStore } from './attachment-store.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createDraftStore } from './draft-store.ts';
import { PASTED_TEXT_ATTACHMENT_THRESHOLD_BYTES } from './text-paste.ts';

withDom();
withWire();

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

function box() {
  const files = createAttachmentStore();
  render(
    <ToastProvider>
      <ChatComposer draftKey="c1" conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={createDraftStore()} files={files} />
    </ToastProvider>,
  );
  return { files, names: () => files.files('c1').map((f) => f.file.name) };
}

const png = (name = 'shop.png') => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' });
const surface = () => document.querySelector('[data-chat-composer-surface]')!;

function clipboard(files: readonly File[], text = '', html = ''): DataTransfer {
  const data = new DataTransfer();
  for (const file of files) data.items.add(file);
  if (text) data.setData('text/plain', text);
  if (html) data.setData('text/html', html);
  return data;
}

describe('files coming into the box', () => {
  test('a pasted picture becomes a tile the person can remove, and the box can send it', async () => {
    const b = box();
    await act(async () => void fireEvent.paste(promptBox(), { clipboardData: clipboard([png()]) }));
    expect(b.names()).toEqual(['shop.png']);
    expect((page().getByRole('button', { name: 'Submit message' }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Remove shop.png' })));
    expect(b.names()).toEqual([]);
  });

  test('a picture pasted beside the words of a chat message attaches, and the words paste as words', async () => {
    const b = box();
    await act(async () => void fireEvent.paste(promptBox(), { clipboardData: clipboard([png()], 'Look at this', '<p>Look at this</p><img src="https://example.com/a.png">') }));
    expect(b.names()).toEqual(['shop.png']);
  });

  test('a paste of words too long for the message comes in as a text file', async () => {
    const b = box();
    await typeInto('See the log');
    const long = 'x'.repeat(Math.min(PASTED_TEXT_ATTACHMENT_THRESHOLD_BYTES, MESSAGE_MAX_CHARS + 1));
    await act(async () => void fireEvent.paste(promptBox(), { clipboardData: clipboard([], long) }));
    expect(b.names()).toEqual(['pasted-text.txt']);
    expect(promptValue()).toBe('See the log');
  });

  test('files dropped on the box come in, and one it cannot send is left out', async () => {
    const b = box();
    const dataTransfer = clipboard([png(), new File(['x'], 'archive.zip', { type: 'application/zip' })]);
    await act(async () => void fireEvent.dragEnter(surface(), { dataTransfer }));
    expect(surface().hasAttribute('data-file-drop')).toBe(true);
    await act(async () => void fireEvent.drop(surface(), { dataTransfer }));
    expect(surface().hasAttribute('data-file-drop')).toBe(false);
    expect(b.names()).toEqual(['shop.png']);
    expect(page().getByText('archive.zip: Sprout reads pictures, PDFs, and text files.')).not.toBeNull();
  });

  test("a Word file dropped on the box goes to the person's own store and comes in as its mention, never as a file on the message", async () => {
    const b = box();
    const sent = wire(() => ({ file: { address: 'files/NEW4', name: 'Plan.docx' } }));
    const dataTransfer = clipboard([new File(['PK'], 'Plan.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })]);
    await act(async () => void fireEvent.drop(surface(), { dataTransfer }));
    await settle();
    expect(sent.map((c) => [c.method, c.url])).toEqual([['POST', '/api/v1/files?name=Plan.docx']]);
    expect(b.names()).toEqual([]);
    expect(promptValue()).toContain('@files/NEW4');
  });

  test('the attach button opens the picker, and what is picked comes in', async () => {
    const b = box();
    const picker = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    let opened = false;
    picker.addEventListener('click', (event) => {
      opened = true;
      event.preventDefault();
    });
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Attach files' })));
    expect(opened).toBe(true);
    Object.defineProperty(picker, 'files', { value: [png('picked.png')], configurable: true });
    await act(async () => void fireEvent.change(picker));
    expect(b.names()).toEqual(['picked.png']);
  });
});
