// upstream: t3code asks.questions@0aa73de7a841c1bdd6dc64141f893f20e37b956a
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, jest, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { Answer, Question } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { promptBox, promptValue, typeInto } from '../testing/prompt-box.ts';
import { ChatComposer } from './chat-composer.tsx';
import { createDraftStore } from './draft-store.ts';

withDom();

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const conversation: Conversation = { seq: 1, title: '', state: 'waiting', model: 'harbor-large', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [] };

const shop: Question = { question: 'Which shop?', header: 'Shop', options: [{ label: 'North', description: 'The north shop' }, { label: 'South', description: 'The south shop' }], multiSelect: false };
const dock: Question = { question: 'Which dock?', header: 'Dock', options: [{ label: 'East', description: 'The east dock' }], multiSelect: false };

function mount(questions: Question[], extra?: React.ReactNode) {
  const answers: [string, Answer][] = [];
  render(
    <>
      {extra}
      <ChatComposer
        draftKey="c1"
        conversation={conversation}
        configured
        roomy={false}
        mode="default"
        onMode={() => undefined}
        onSend={() => true}
        onStop={() => undefined}
        onForceStop={async () => undefined}
        drafts={createDraftStore()}
        editingQueued={false}
        question={{ ask: 'ask_1', questions }}
        onAnswer={async (ask, answer) => void answers.push([ask, answer])}
      />
    </>,
  );
  return answers;
}

const box = promptBox;
const later = (ms: number): void => void act(() => void jest.advanceTimersByTime(ms));

test('a single choice moves on by itself, and the last question sends the answers by their text', async () => {
  jest.useFakeTimers();
  const answers = mount([shop, dock]);
  fireEvent.click(page().getByRole('button', { name: /North/ }));
  later(250);
  expect(page().getByText('Which dock?')).toBeTruthy();
  fireEvent.click(page().getByRole('button', { name: /East/ }));
  later(250);
  expect(answers).toEqual([['ask_1', { answers: { 'Which shop?': 'North', 'Which dock?': 'East' } }]]);
});

test('a digit picks its choice, unless the focus is in a dialog', async () => {
  jest.useFakeTimers();
  const answers = mount(
    [shop],
    <div role="dialog">
      <button type="button" aria-label="Focused" />
    </div>,
  );
  const focused = page().getByRole('button', { name: 'Focused' });
  focused.focus();
  fireEvent.keyDown(focused, { key: '2' });
  later(250);
  expect(answers).toEqual([]);
  fireEvent.keyDown(document.body, { key: '2' });
  later(250);
  expect(answers).toEqual([['ask_1', { answers: { 'Which shop?': 'South' } }]]);
});

test('Option or Alt with a digit picks a choice from the message box, where a bare digit types', async () => {
  jest.useFakeTimers();
  const answers = mount([shop]);
  const north = page().getByRole('button', { name: /North/ });
  expect(north.textContent).toContain('1');
  act(() => box().focus());
  expect(north.textContent).toMatch(/(⌥|Alt\+)1$/);
  fireEvent.keyDown(box(), { key: '1', code: 'Digit1', metaKey: true });
  fireEvent.keyDown(box(), { key: '!', code: 'Digit1', altKey: true, shiftKey: true });
  later(250);
  expect(answers).toEqual([]);
  fireEvent.keyDown(box(), { key: '¡', code: 'Digit2', altKey: true });
  later(250);
  expect(answers).toEqual([['ask_1', { answers: { 'Which shop?': 'South' } }]]);
});

test('a question that arrives while the person types waits until they pause, so the draft keeps its keys', async () => {
  jest.useFakeTimers();
  const drafts = createDraftStore();
  const draw = (question?: { ask: string; questions: Question[] }) => (
    <ChatComposer draftKey="c1" conversation={conversation} configured roomy={false} mode="default" onMode={() => undefined} onSend={() => true} onStop={() => undefined} onForceStop={async () => undefined} drafts={drafts} question={question} onAnswer={async () => undefined} />
  );
  const view = render(draw());
  fireEvent.focusIn(box());
  await typeInto('Draw the');
  view.rerender(draw({ ask: 'ask_1', questions: [shop] }));
  expect(page().queryByText('Which shop?')).toBeNull();
  expect(promptValue()).toBe('Draw the');
  later(1500);
  expect(page().getByText('Which shop?')).toBeTruthy();
});
