import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, jest, mock, test } from 'bun:test';
import { act, cleanup, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { page } from '../testing/page.ts';
import { ComposerPrimaryActions } from './primary-actions.tsx';

withDom();

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

function setup() {
  return {
    canOperateThread: true,
    isRunning: true,
    canInterrupt: true,
    isSendBusy: false,
    sendDisabledReason: null,
    hasSendableContent: false,
    onInterrupt: mock(() => undefined),
    onSubmitMessage: mock((_event: unknown, _alternate: boolean) => undefined),
  } satisfies ComponentProps<typeof ComposerPrimaryActions>;
}

const button = (name: string) => page().getByRole('button', { name }) as HTMLButtonElement;

test('keeps repeat Stop clicks from reaching the send that replaces it', () => {
  jest.useFakeTimers();
  const props = setup();
  const view = render(<ComposerPrimaryActions {...props} />);
  act(() => button('Stop generation').click());
  act(() => button('Stopping').click());
  expect(button('Stopping').disabled).toBe(true);
  expect(props.onInterrupt).toHaveBeenCalledTimes(1);
  view.rerender(<ComposerPrimaryActions {...props} isRunning={false} canInterrupt={false} hasSendableContent />);
  expect(page().queryByRole('button', { name: 'Stop generation' })).toBeNull();
  for (let i = 0; i < 20; i++) act(() => button('Submit message').click());
  act(() => void jest.advanceTimersByTime(499));
  act(() => button('Submit message').click());
  expect(props.onSubmitMessage).not.toHaveBeenCalled();
  act(() => void jest.advanceTimersByTime(1));
  act(() => button('Submit message').click());
  expect(props.onSubmitMessage).toHaveBeenCalledTimes(1);
  view.rerender(<ComposerPrimaryActions {...props} />);
  expect(button('Stop generation').disabled).toBe(false);
});

test('keeps a pending stop when the run id clears and resets it for a different run', () => {
  const props = setup();
  const view = render(<ComposerPrimaryActions {...props} runId="first" />);
  act(() => button('Stop generation').click());
  view.rerender(<ComposerPrimaryActions {...props} runId={null} />);
  expect(button('Stopping').disabled).toBe(true);
  view.rerender(<ComposerPrimaryActions {...props} runId="second" />);
  expect(button('Stop generation').disabled).toBe(false);
});

