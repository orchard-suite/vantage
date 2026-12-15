/**
 * A stand-in for the hub's event stream in a chat test: it records each
 * address a store opens and lets the test send events on it, drop it, or
 * close it for good.
 */
import type { ConversationEvent, EventBody } from '../../../../hub/src/sprout/contract.ts';
import { STREAM_EVENT } from '../../../../hub/src/sprout/contract.ts';
import { emptyConversation, fold, type Conversation } from '../state/conversation.ts';
import { Conversations, type Source } from '../state/store.ts';

export class FakeSource implements Source {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 0;
  closed = false;
  private readonly listeners: ((e: { readonly data: string }) => void)[] = [];

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (e: { readonly data: string }) => void): void {
    if (type === STREAM_EVENT) this.listeners.push(listener);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  /** The hub accepted the stream. */
  opens(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  /** The hub sends these events. */
  sends(...events: readonly ConversationEvent[]): void {
    for (const e of events) for (const l of this.listeners) l({ data: JSON.stringify(e) });
  }

  /** The connection dropped; the browser tries again. */
  drops(): void {
    this.readyState = 0;
    this.onerror?.();
  }

  /** The hub refused the stream; the browser gives up. */
  refuses(): void {
    this.readyState = 2;
    this.onerror?.();
  }
}

/** Conversations that read from stand-in streams, with each stream opened so far. */
export function fakeConversations(): { readonly conversations: Conversations; readonly sources: FakeSource[]; last(): FakeSource } {
  const sources: FakeSource[] = [];
  const conversations = new Conversations((url) => {
    const s = new FakeSource(url);
    sources.push(s);
    return s;
  });
  return {
    conversations,
    sources,
    last: () => {
      const s = sources[sources.length - 1];
      if (!s) throw new Error('no initiative was opened');
      return s;
    },
  };
}

/** Events in order from a place, each a second after the last. */
export function events(bodies: readonly EventBody[], from = 1): ConversationEvent[] {
  return bodies.map((b, i) => ({ ...b, seq: from + i, at: new Date(Date.UTC(2026, 0, 5, 9, 0, from + i)).toISOString() }) as ConversationEvent);
}

/** The conversation after these events, in order, on top of what it already held. */
export function conversationOf(bodies: readonly EventBody[], from: Conversation = emptyConversation()): Conversation {
  return events(bodies, from.seq + 1).reduce(fold, from);
}
