import { setViewport, withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { Conversation } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { promptBox } from '../testing/prompt-box.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createAttachmentStore } from './attachment-store.ts';
import { createDraftStore } from './draft-store.ts';

withDom();

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };
const frames = (): Promise<void> => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 40));
});

const phone = (on: boolean): void => (on ? setViewport(390, 844) : setViewport(1024, 768));
beforeEach(() => phone(true));
afterEach(() => phone(false));

function mount(prompt = '', files: readonly File[] = [], shown: Conversation = conversation, onStop: () => void = () => undefined) {
  const drafts = createDraftStore();
  if (prompt) drafts.setPrompt('c1', prompt);
  const store = createAttachmentStore();
  store.add('c1', files);
  render(<ChatComposer draftKey="c1" conversation={shown} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={onStop} onForceStop={async () => undefined} drafts={drafts} files={store} />);
}

const note = (name: string) => new File(['stock'], name, { type: 'text/markdown' });

test('on a phone the box folds to one row with its draft, and a tap opens it with the caret in the box', async () => {
  mount('Draw the shop');
  const row = page().getByRole('button', { name: 'Expand composer' });
  expect(row.textContent).toBe('Draw the shop');
  fireEvent.click(row);
  await frames();
  expect(page().queryByRole('button', { name: 'Expand composer' })).toBeNull();
  expect(promptBox().contains(document.activeElement)).toBe(true);
});

test('the folded box names its files before the draft, so a phone still shows what goes with it', () => {
  mount('Compare these', [note('prices.md')]);
  expect(page().getByRole('button', { name: 'Expand composer' }).textContent).toBe('prices.mdCompare these');
  cleanup();
  mount('', [note('prices.md'), note('stock.md')]);
  expect(page().getByRole('button', { name: 'Expand composer' }).textContent).toBe('2 files');
});

test('the box folds again when focus leaves it', async () => {
  mount();
  fireEvent.click(page().getByRole('button', { name: 'Expand composer' }));
  await frames();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  fireEvent.blur(promptBox());
  await frames();
  expect(page().getByRole('button', { name: 'Expand composer' })).toBeTruthy();
});

test('a draft with a new line never folds', () => {
  mount('Draw the shop\nand the dock');
  expect(page().queryByRole('button', { name: 'Expand composer' })).toBeNull();
});

// upstream: t3code apps/web/src/components/chat/ComposerPrimaryActions.browser.test.tsx (the collapsed composer's Stop)
test("swaps the folded box's send button for Stop while a turn can be stopped", () => {
  const working: Conversation = { ...conversation, state: 'working', turns: [{ id: 't1', seq: 1, model: 'harbor-large', startedAt: '2026-01-05T09:00:00.000Z' }] };
  let stops = 0;
  mount('Draw the shop', [], working);
  expect(page().getByRole('button', { name: 'Queue message' })).toBeTruthy();
  expect(page().queryByRole('button', { name: 'Stop generation' })).toBeNull();
  cleanup();
  mount('', [], working, () => void stops++);
  fireEvent.click(page().getByRole('button', { name: 'Stop generation' }));
  expect(stops).toBe(1);
  expect((page().getByRole('button', { name: 'Stopping' }) as HTMLButtonElement).disabled).toBe(true);
  cleanup();
  mount('', [], conversation);
  expect(page().queryByRole('button', { name: 'Stop generation' })).toBeNull();
});
