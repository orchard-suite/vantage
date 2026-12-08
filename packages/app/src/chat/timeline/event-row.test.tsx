// upstream: t3code apps/web/src/components/chat/BackgroundWorkDetails.browser.test.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { page, settle } from '../testing/page.ts';
import { conversationOf } from '../testing/stream.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { MessagesTimeline } from './messages-timeline.tsx';
import { forgetTimelinePosition } from './timeline-scroll-anchoring.ts';

withDom();
afterEach(() => {
  cleanup();
  forgetTimelinePosition('c1');
});

class QuietResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
let realResizeObserver: typeof ResizeObserver | undefined;
beforeAll(() => {
  realResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = QuietResizeObserver as unknown as typeof ResizeObserver;
});
afterAll(() => {
  if (realResizeObserver) globalThis.ResizeObserver = realResizeObserver;
});

const sent: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Check the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const agent = (call: string, description: string, background = false): EventBody[] => [
  { kind: 'tool.started', turn: 't1', call, name: 'Agent', input: { description, prompt: `Read ${description} and say what is wrong.`, subagent_type: 'general-purpose', ...(background ? { run_in_background: true } : {}) } },
  { kind: 'task.started', task: `task-${call}`, description, call, background },
];
const step = (call: string, parent: string, address: string): EventBody => ({ kind: 'tool.started', turn: 't1', call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] }, parent });

function show(bodies: readonly EventBody[]) {
  return render(
    <ToastProvider>
      <MessagesTimeline conversationId="c1" conversation={conversationOf(bodies)} pending={[]} loading={false} endInset={0} hideEmpty={false} onShowScrollToEndChange={() => undefined} />
    </ToastProvider>,
  );
}

describe('a subagent in the conversation', () => {
  test('is one card that opens what it was told and each step it took, read only', async () => {
    show([...sent, ...agent('a1', 'the shop floor'), step('s1', 'a1', 'harbor/shop-floor')]);
    expect(document.querySelector('[data-work-entry-id="s1"]')).toBeNull();
    const card = page().getByRole('button', { name: 'Open the shop floor' });
    expect(card.getAttribute('aria-description')).toBe('Running');
    fireEvent.click(card);
    await settle();
    const dialog = page().getByRole('dialog');
    expect(dialog.textContent).toContain('Read only. This subagent cannot take messages.');
    expect(dialog.textContent).toContain('Read the shop floor and say what is wrong.');
    expect(dialog.querySelector('[data-work-entry-id="s1"]')).not.toBeNull();
    expect(dialog.textContent).toContain('Sprout · general-purpose');
  });

  test('several started together are one group that opens to each', async () => {
    show([...sent, ...agent('a1', 'the shop floor'), ...agent('a2', 'the loading dock')]);
    const group = page().getByRole('button', { name: '2 subagents' });
    expect(group.getAttribute('aria-description')).toBe('2 working');
    expect(page().queryByRole('button', { name: 'Open the loading dock' })).toBeNull();
    fireEvent.click(group);
    await settle();
    expect(page().getByRole('button', { name: 'Open the loading dock' })).not.toBeNull();
  });

  test('one that runs in the background offers Details on the work line, and opens from there', async () => {
    show([...sent, ...agent('a1', 'the stock room', true), { kind: 'tool.ended', call: 'a1', output: 'Running in the background.', error: false }]);
    fireEvent.click(page().getByRole('button', { name: 'Details' }));
    await settle();
    expect(page().getByRole('dialog').textContent).toContain('Background work');
    fireEvent.click(page().getByRole('button', { name: 'Open subagent' }));
    await settle();
    expect(page().getByRole('dialog').textContent).toContain('Read the stock room and say what is wrong.');
  });
});
