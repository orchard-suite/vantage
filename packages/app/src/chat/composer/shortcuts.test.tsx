import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import type { ConversationMode, SproutModels } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation } from '../state/conversation.ts';
import { page, settle } from '../testing/page.ts';
import { ChatComposer, type ChatComposerHandle } from './chat-composer.tsx';
import { isMac } from './dispatch.ts';
import { createDraftStore } from './draft-store.ts';
import { composerShortcutCommand, useComposerShortcuts } from './shortcuts.ts';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const conversation: Conversation = { seq: 1, title: '', state: 'done', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };
const MODELS: SproutModels = { models: [{ value: 'harbor-large', name: 'Harbor Large', description: 'The most able', efforts: ['low', 'high'] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };

function Probe({ modes }: { readonly modes: ConversationMode[] }) {
  const box = useRef<ChatComposerHandle>(null);
  useComposerShortcuts(box, true);
  return (
    <div data-slot="composer-shell">
      <ChatComposer ref={box} draftKey="c1" conversation={conversation} configured roomy={false} mode="default" onMode={(m) => void modes.push(m)} modelPicker={{ models: MODELS, model: '', effort: undefined, onModel: () => undefined, onEffort: () => undefined }} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={createDraftStore()} />
    </div>
  );
}

const chord = (key: string): void => {
  fireEvent.keyDown(document.body, { key, shiftKey: true, metaKey: isMac(), ctrlKey: !isMac() });
};

test('Command or Control with Shift and a letter names a control, and nothing else does', () => {
  expect(composerShortcutCommand({ key: 'M', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false }, true)).toBe('modelPicker.toggle');
  expect(composerShortcutCommand({ key: 'e', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false }, false)).toBe('composer.effort');
  expect(composerShortcutCommand({ key: 'a', metaKey: false, ctrlKey: true, shiftKey: true, altKey: false }, true)).toBeNull();
  expect(composerShortcutCommand({ key: 'a', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, true)).toBeNull();
});

test('the plan chord presses the plan toggle', () => {
  const modes: ConversationMode[] = [];
  render(<Probe modes={modes} />);
  chord('A');
  expect(modes).toEqual(['plan']);
});

test('the model chord opens the model picker, and again closes it', async () => {
  render(<Probe modes={[]} />);
  await act(async () => chord('M'));
  expect(page().getByRole('combobox', { name: 'Search models' })).toBeTruthy();
  await act(async () => chord('M'));
  await settle();
  expect(page().queryByRole('combobox', { name: 'Search models' })).toBeNull();
});
