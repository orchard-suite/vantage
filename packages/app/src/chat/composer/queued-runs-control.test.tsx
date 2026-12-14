import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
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
  test('each queued message can be sent now, edited in the box, or removed', async () => {
    const { calls, props } = setup();
    render(<QueuedRunsControl {...props} />);
    expect(page().getByRole('region', { name: '2 queued messages' })).toBeDefined();
    expect(page().getByRole('listitem', { name: 'Queued message 1 of 2, not sent' })).toBeDefined();
    await act(async () => void fireEvent.click(page().getAllByRole('button', { name: /Send now/ })[0]!));
    fireEvent.click(page().getAllByRole('button', { name: 'Edit queued message' })[1]!);
    await act(async () => void fireEvent.click(page().getAllByRole('button', { name: 'Remove queued message' })[0]!));
    expect(calls).toEqual(['now q1', 'edit q2 Second follow up', 'drop q1']);
  });

  test('the message open in the box says so and offers Cancel in place of its controls', () => {
    const { calls, props } = setup({ editingId: 'q1' });
    render(<QueuedRunsControl {...props} />);
    const first = page().getByRole('listitem', { name: 'Queued message 1 of 2, not sent' });
    expect(first.getAttribute('aria-current')).toBe('true');
    expect(first.textContent).toContain('Editing in the message box');
    fireEvent.click(button('Cancel editing queued message'));
    expect(calls).toEqual(['cancel']);
    expect(page().getAllByRole('button', { name: 'Edit queued message' })).toHaveLength(1);
  });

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

  test('an empty queue shows nothing and takes no key', () => {
    const { props } = setup({ queue: [] });
    const ref = createRef<QueuedRunsControlHandle>();
    const view = render(<QueuedRunsControl {...props} ref={ref} />);
    expect(view.container.innerHTML).toBe('');
    expect(ref.current?.steerNext(false) ?? false).toBe(false);
    expect(ref.current?.editLatest(false) ?? false).toBe(false);
  });

  test('a message still on its way says it is saving and cannot be acted on yet', () => {
    const { props } = setup({ queue: [], saving: [{ key: 'send-1', text: 'And the stock room' }] });
    render(<QueuedRunsControl {...props} />);
    const item = page().getByRole('listitem', { name: 'Queued message 1 of 1, not sent' });
    expect(item.textContent).toContain('Saving');
    expect(button('Edit queued message').disabled).toBe(true);
    expect(button('Remove queued message').disabled).toBe(true);
  });

  test('a long queue shows its first messages and a button that shows the rest', () => {
    const { props } = setup({ queue: ['one', 'two', 'three', 'four'].map((t, i) => queued(`q${i}`, t)) });
    render(<QueuedRunsControl {...props} />);
    expect(page().getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(button('Show all 4 queued'));
    expect(page().getAllByRole('listitem')).toHaveLength(4);
    expect(button('Show fewer').getAttribute('aria-expanded')).toBe('true');
  });

  test('shows a queued code fragment with its first line\'s indentation', () => {
    const fragment = '  retries: 3\n  timeout: 30';
    const { props } = setup({ queue: [queued('q1', fragment)] });
    render(<QueuedRunsControl {...props} />);
    expect(page().getByText('retries: 3', { exact: false }).textContent).toBe(fragment);
  });

  test('does not draw again while the answer initiatives and the queue stays as it was', () => {
    const { props } = setup();
    // The handle is made again each time the queue draws, so it counts the draws.
    const ref = createRef<QueuedRunsControlHandle>();
    const view = render(<QueuedRunsControl {...props} ref={ref} />);
    const settled = ref.current;
    view.rerender(<QueuedRunsControl {...props} ref={ref} />);
    view.rerender(<QueuedRunsControl {...props} ref={ref} />);
    expect(ref.current).toBe(settled);
    view.rerender(<QueuedRunsControl {...props} ref={ref} queue={[queued('q1', 'First follow up')]} />);
    expect(ref.current).not.toBe(settled);
  });
});
