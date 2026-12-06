import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf } from '../testing/stream.ts';
import { ThreadActivityAnnouncer } from './thread-activity-announcer.tsx';

withDom();
afterEach(() => {
  jest.useRealTimers();
});

const run = 't1';
const prompt: EventBody[] = [{ kind: 'sent', id: 'prompt', text: 'Draw the shop' }, { kind: 'turn.started', turn: run, model: 'harbor-large' }, { kind: 'state', state: 'working' }];
const says = (words: string): EventBody => ({ kind: 'text', turn: run, block: 0, delta: words });
const reading = (call: string, address: string): EventBody => ({ kind: 'tool.started', turn: run, call, name: 'mcp__vantage__vantage_read', input: { addresses: [address] } });

type Props = ComponentProps<typeof ThreadActivityAnnouncer>;
const announcer = (props: Partial<Props>) => <ThreadActivityAnnouncer threadKey="c1" status="working" requestId={null} runId={run} runStatus="running" detailBehind={false} level="everything" conversation={conversationOf(prompt)} {...props} />;

const regions = (container: HTMLElement) => ({
  detail: container.querySelector<HTMLElement>('[data-chat-announce="detail"]')!,
  status: container.querySelector<HTMLElement>('[data-chat-announce="status"]')!,
});

describe('what a screen reader hears of the open conversation', () => {
  test('keeps a message beside the status that follows it, then reads the newest step', () => {
    const screen = render(announcer({ status: 'idle', runStatus: 'completed' }));
    const { detail, status } = regions(screen.container);
    expect(detail.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-live')).toBe('polite');
    const entries = [...prompt, says('Checking the repo'), reading('c1', 'shop/till')];
    const heard: [status: string, detail: string][] = [];
    jest.useFakeTimers();
    for (const props of [{}, { conversation: conversationOf(entries) }, { conversation: conversationOf(entries), status: 'input', requestId: 'request-1' }, { conversation: conversationOf([...entries, reading('c2', 'shop/counter')]) }] satisfies readonly Partial<Props>[]) {
      screen.rerender(announcer(props));
      heard.push([status.textContent, detail.textContent]);
    }
    act(() => {
      jest.advanceTimersByTime(2_000);
    });
    heard.push([status.textContent, detail.textContent]);

    expect(heard).toEqual([
      ['Working', ''],
      ['Working', 'Sprout: Checking the repo'],
      ['Needs your input', 'Sprout: Checking the repo'],
      ['Needs your input', 'Sprout: Checking the repo'],
      ['Needs your input', 'Reading shop/counter'],
    ]);
  });

  test('says only how the turn stands at the status level, and nothing for a conversation just opened', () => {
    const entries = [...prompt, says('Checking the repo'), reading('c1', 'shop/till')];
    const screen = render(announcer({ level: 'status', conversation: undefined }));
    const { detail, status } = regions(screen.container);
    // Opening a conversation at work replays nothing.
    expect([status.textContent, detail.textContent]).toEqual(['', '']);
    screen.rerender(announcer({ level: 'status', conversation: conversationOf(entries), status: 'input', requestId: 'request-1' }));
    expect([status.textContent, detail.textContent]).toEqual(['Needs your input', '']);
    screen.rerender(announcer({ level: 'status', conversation: conversationOf(entries), status: 'idle', runStatus: 'completed' }));
    expect([status.textContent, detail.textContent]).toEqual(['Done', '']);
  });

  test('another conversation starts silent, and no conversation clears what was said', () => {
    const screen = render(announcer({ status: 'idle', runStatus: 'completed' }));
    const { status } = regions(screen.container);
    screen.rerender(announcer({}));
    expect(status.textContent).toBe('Working');
    screen.rerender(announcer({ threadKey: 'c2' }));
    expect(status.textContent).toBe('');
    screen.rerender(announcer({ threadKey: 'c2', status: 'idle', runStatus: 'failed' }));
    expect(status.textContent).toBe('Failed');
    screen.rerender(announcer({ threadKey: null }));
    expect(status.textContent).toBe('');
  });

  test('says nothing while the conversation is still arriving, then how it stands', () => {
    const screen = render(announcer({ status: 'idle', runStatus: 'completed' }));
    const { status } = regions(screen.container);
    screen.rerender(announcer({ detailBehind: true }));
    expect(status.textContent).toBe('');
    screen.rerender(announcer({}));
    expect(status.textContent).toBe('Working');
  });
});
