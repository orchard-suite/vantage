import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, render } from '@testing-library/react';
import { createRef, type ComponentProps } from 'react';
import type { Queued } from '../state/conversation.ts';
import { page } from '../testing/page.ts';
import { QueuedRunsControl, type QueuedRunsControlHandle } from './queued-runs-control.tsx';

withDom();

afterEach(cleanup);

const queued = (id: string, text: string): Queued => ({ id, text, at: '2026-01-05T09:00:00.000Z' });

function setup(over: Partial<ComponentProps<typeof QueuedRunsControl>> = {}) {
  const calls: string[] = [];
  const props = {
    queue: [queued('q1', 'First follow up'), queued('q2', 'Second follow up')],
    saving: [],
    editingId: null,
    onSendNow: async (id: string) => void calls.push(`now ${id}`),
    onRemove: async (id: string) => void calls.push(`drop ${id}`),
    onEdit: ({ id, text }: { id: string; text: string }) => void calls.push(`edit ${id} ${text}`),
    onCancelEdit: () => void calls.push('cancel'),
    ...over,
  } satisfies ComponentProps<typeof QueuedRunsControl>;
  return { calls, props };
}

const button = (name: string) => page().getByRole('button', { name }) as HTMLButtonElement;

describe('the queue', () => {

  test('keeps the send shortcut without sending while the first queued message is being edited', async () => {
    const { calls, props } = setup({ editingId: 'q1' });
    const ref = createRef<QueuedRunsControlHandle>();
    const view = render(<QueuedRunsControl {...props} ref={ref} />);
    expect(ref.current?.steerNext(false)).toBe(true);
    expect(calls).toEqual([]);
    view.rerender(<QueuedRunsControl {...props} ref={ref} editingId="q2" />);
    await act(async () => void expect(ref.current?.steerNext(false)).toBe(true));
    expect(calls).toEqual(['now q1']);
    // A held key repeats: it sends once.
    await act(async () => void expect(ref.current?.steerNext(true)).toBe(true));
    expect(calls).toEqual(['now q1']);
  });

  test('the edit shortcut opens the last queued message, and leaves the key alone while one is open', () => {
    const { calls, props } = setup();
    const ref = createRef<QueuedRunsControlHandle>();
    const view = render(<QueuedRunsControl {...props} ref={ref} />);
    act(() => void expect(ref.current?.editLatest(false)).toBe(true));
    expect(calls).toEqual(['edit q2 Second follow up']);
    view.rerender(<QueuedRunsControl {...props} ref={ref} editingId="q2" />);
    expect(ref.current?.editLatest(false)).toBe(false);
  });

});
