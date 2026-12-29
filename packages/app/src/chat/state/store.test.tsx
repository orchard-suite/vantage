import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { page, settle, nextFrame } from '../testing/page.ts';
import { events, fakeConversations } from '../testing/stream.ts';
import { useConversation, type Conversations, type Held } from './store.ts';

withDom();

/** Longer than a frame: what a store was sent is published by then. */

const summary = (over: Partial<ConversationSummary> = {}): ConversationSummary => ({ id: 'c1', title: 'The shop', state: 'done', model: 'harbor-large', host: 'sandbox', createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z', seq: 0, ...over });

describe("a conversation's store", () => {
  test('listens only while read, tells its readers once a frame, and comes back from the place it holds', async () => {
    const f = fakeConversations();
    const store = f.conversations.of('c1');
    expect(f.sources).toHaveLength(0);
    const told: Held[] = [];
    const leave = store.subscribe(() => told.push(store.read()));
    const also = store.subscribe(() => undefined);
    expect(f.sources.map((s) => s.url)).toEqual(['/api/sprout/conversations/c1/events']);

    f.last().opens();
    f.last().sends(
      ...events([
        { kind: 'sent', id: 'm1', text: 'Draw the shop' },
        { kind: 'turn.started', turn: 't1', model: 'harbor-large' },
        { kind: 'text', turn: 't1', block: 0, delta: 'Drawing.' },
      ]),
    );
    expect(told).toHaveLength(0);
    await nextFrame();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ stream: 'live', loading: false });
    expect(store.read().conversation.entries.map((e) => e.kind)).toEqual(['message', 'text']);

    also();
    expect(f.last().closed).toBe(false);
    leave();
    expect(f.last().closed).toBe(true);
    expect(store.read().conversation.seq).toBe(3);

    const back = f.conversations.of('c1').subscribe(() => undefined);
    expect(f.sources.map((s) => s.url)).toEqual(['/api/sprout/conversations/c1/events', '/api/sprout/conversations/c1/events?after=3']);
    back();
  });

  test('is loading until it holds the place the hub named, and a later word from the hub raises that place', async () => {
    const f = fakeConversations();
    const store = f.conversations.of('c1', summary({ seq: 2, state: 'working' }));
    expect(store.read()).toMatchObject({ loading: true, conversation: { title: 'The shop', state: 'working' } });
    const leave = store.subscribe(() => undefined);
    const [one, two, three] = events([
      { kind: 'sent', id: 'm1', text: 'Draw the shop' },
      { kind: 'state', state: 'working' },
      { kind: 'state', state: 'done' },
    ]);
    f.last().sends(one!);
    await nextFrame();
    expect(store.read().loading).toBe(true);
    f.last().sends(two!);
    await nextFrame();
    expect(store.read().loading).toBe(false);

    f.conversations.of('c1', summary({ seq: 3 }));
    await nextFrame();
    expect(store.read().loading).toBe(true);
    f.last().sends(three!);
    await nextFrame();
    expect(store.read()).toMatchObject({ loading: false, conversation: { state: 'done' } });
    leave();
  });

  test('a finished conversation never reads as working while its old turns come in, and one that moved on while nobody read it stands as the hub says', async () => {
    const f = fakeConversations();
    const store = f.conversations.of('c1', summary({ seq: 4 }));
    const leave = store.subscribe(() => undefined);
    const all = events([
      { kind: 'state', state: 'working' },
      { kind: 'state', state: 'done' },
      { kind: 'state', state: 'working' },
      { kind: 'state', state: 'done' },
      { kind: 'state', state: 'working' },
    ]);
    for (const e of all.slice(0, 4)) {
      f.last().sends(e);
      await nextFrame();
      expect(store.read().conversation.state).toBe('done');
    }
    f.last().sends(all[4]!);
    await nextFrame();
    expect(store.read()).toMatchObject({ loading: false, conversation: { state: 'working' } });
    leave();
    f.conversations.of('c1', summary({ seq: 6 }));
    const back = store.subscribe(() => undefined);
    await nextFrame();
    expect(store.read()).toMatchObject({ loading: true, conversation: { state: 'done' } });
    back();
  });

  test('says when its initiative is lost, when it is back, and when the hub refused it for good', async () => {
    const f = fakeConversations();
    const store = f.conversations.of('c1', summary({ seq: 5 }));
    const leave = store.subscribe(() => undefined);
    expect(store.read().stream).toBe('opening');
    f.last().opens();
    await nextFrame();
    expect(store.read().stream).toBe('live');
    f.last().drops();
    await nextFrame();
    expect(store.read()).toMatchObject({ stream: 'lost', loading: true });
    f.last().opens();
    await nextFrame();
    expect(store.read().stream).toBe('live');
    f.last().refuses();
    await nextFrame();
    expect(store.read()).toMatchObject({ stream: 'closed', loading: false });
    leave();
  });

  test('the last sixteen conversations stay in memory, and a forgotten one starts over', () => {
    const f = fakeConversations();
    const first = f.conversations.of('c0');
    const oldest = f.conversations.of('c1');
    for (let i = 2; i <= 15; i++) f.conversations.of(`c${i}`);
    expect(f.conversations.of('c0')).toBe(first);
    f.conversations.of('c16');
    expect(f.conversations.of('c0')).toBe(first);
    expect(f.conversations.of('c1')).not.toBe(oldest);
    const second = f.conversations.of('c2');
    f.conversations.forget('c2');
    expect(f.conversations.of('c2')).not.toBe(second);
  });
});

function Title({ id, from }: { id: string | null; from: Conversations }) {
  const held = useConversation(id, undefined, from);
  return <p>{held ? `${held.conversation.title || 'Untitled'} (${held.conversation.entries.length})` : 'No conversation'}</p>;
}

describe('a component that reads a conversation', () => {
  test('draws it as its events arrive, and moves to another when its id changes', async () => {
    const f = fakeConversations();
    const view = render(<Title id={null} from={f.conversations} />);
    expect(page().queryByText('No conversation')).not.toBeNull();
    expect(f.sources).toHaveLength(0);

    view.rerender(<Title id="c1" from={f.conversations} />);
    expect(page().queryByText('Untitled (0)')).not.toBeNull();
    f.last().sends(...events([{ kind: 'titled', title: 'The shop' }, { kind: 'sent', id: 'm1', text: 'Draw it' }]));
    await nextFrame();
    expect(page().queryByText('The shop (1)')).not.toBeNull();

    view.rerender(<Title id="c2" from={f.conversations} />);
    expect(f.sources[0]?.closed).toBe(true);
    expect(f.sources.map((s) => s.url)).toEqual(['/api/sprout/conversations/c1/events', '/api/sprout/conversations/c2/events']);
    expect(page().queryByText('Untitled (0)')).not.toBeNull();
  });
  test('a mounted view lets go of the conversations it has replaced', async () => {
    const f = fakeConversations();
    const view = render(<Title id="c2" from={f.conversations} />);
    const shown: WeakRef<object>[] = [];
    let seq = 1;
    // Each round, a new answer arrives while the conversation is shown, then the reader switches away.
    for (let round = 0; round < 6; round++) {
      view.rerender(<Title id="c1" from={f.conversations} />);
      f.last().sends(...events([{ kind: 'sent', id: `m${round}`, text: `Update ${round}.` }], seq));
      seq += 1;
      await nextFrame();
      expect(page().queryByText(`Untitled (${round + 1})`)).not.toBeNull();
      shown.push(new WeakRef(f.conversations.of('c1').read().conversation));
      view.rerender(<Title id="c2" from={f.conversations} />);
      await nextFrame();
    }
    // The store keeps the latest, and the view may remember the one before it.
    await nextFrame();
    Bun.gc(true);
    expect(shown.slice(0, -2).flatMap((c, round) => (c.deref() ? [round] : []))).toEqual([]);
  });
});
