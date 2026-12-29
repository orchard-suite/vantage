/**
 * Each open conversation, read from the hub's stream. A store folds the
 * events it is sent and tells its readers at most once a frame. It listens
 * only while something reads it, and comes back from the place it holds, so
 * no event is asked for twice. The last few conversations stay in memory:
 * going back to one draws it at once.
 */
import { useSyncExternalStore } from 'react';
import { parseEvent, SPROUT_API, STREAM_EVENT, type ConversationState, type ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { emptyConversation, fold, type Conversation } from './conversation.ts';
import { openStream } from '../../lib/door.ts';

/** Where the stream stands: not open yet, open, lost and trying again, or closed for good (the hub refused it, as it does once the conversation is deleted). */
export type StreamStatus = 'opening' | 'live' | 'lost' | 'closed';

export interface Held {
  readonly conversation: Conversation;
  readonly stream: StreamStatus;
  /** Whether events the hub already holds are still on their way. */
  readonly loading: boolean;
}

/** The part of an event stream a store uses; a browser's EventSource is one. */
export interface Source {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  readonly readyState: number;
  addEventListener(type: string, listener: (e: { readonly data: string }) => void): void;
  close(): void;
}

export type OpenSource = (url: string) => Source;

/** A stream whose `readyState` is this was closed by the browser and will not try again. */
const CLOSED = 2;
/** How many conversations stay in memory after their readers leave. */
const REMEMBERED = 16;

/** Runs `flush` once on the next frame, however often it is asked before then. */
function oncePerFrame(flush: () => void): { ask(): void; cancel(): void } {
  let waiting: number | ReturnType<typeof setTimeout> | undefined;
  const frames = typeof requestAnimationFrame === 'function';
  return {
    ask() {
      if (waiting !== undefined) return;
      const run = (): void => {
        waiting = undefined;
        flush();
      };
      waiting = frames ? requestAnimationFrame(run) : setTimeout(run, 16);
    },
    cancel() {
      if (waiting === undefined) return;
      if (frames) cancelAnimationFrame(waiting as number);
      else clearTimeout(waiting);
      waiting = undefined;
    },
  };
}

export class ConversationStore {
  private working: Conversation;
  private shown: Held;
  private stream: StreamStatus = 'opening';
  /** The place the hub said the conversation had reached when it was opened. */
  private target: number;
  /** How the hub said the conversation stood at that place. */
  private stands: ConversationState | undefined;
  private source: Source | undefined;
  private readonly readers = new Set<() => void>();
  private readonly frame = oncePerFrame(() => this.publish());

  constructor(
    readonly id: string,
    private readonly open: OpenSource,
    summary?: ConversationSummary,
  ) {
    this.working = emptyConversation(summary);
    this.target = summary?.seq ?? 0;
    this.stands = summary?.state;
    this.shown = this.held();
  }

  private held(): Held {
    const loading = this.stream !== 'closed' && this.working.seq < this.target;
    // The events on their way tell every turn again, so until they are in, the conversation stands as the hub last said, never as an old turn did.
    const conversation = loading && this.stands !== undefined && this.stands !== this.working.state ? { ...this.working, state: this.stands } : this.working;
    return { conversation, stream: this.stream, loading };
  }

  private publish(): void {
    const next = this.held();
    if (next.conversation === this.shown.conversation && next.stream === this.shown.stream && next.loading === this.shown.loading) return;
    this.shown = next;
    for (const tell of [...this.readers]) tell();
  }

  /** What the hub now says of the conversation: a later place means events are on their way. */
  learn(summary: ConversationSummary): void {
    if (summary.seq <= this.target) return;
    this.target = summary.seq;
    this.stands = summary.state;
    this.frame.ask();
  }

  private connect(): void {
    const source = this.open(`${SPROUT_API}/${encodeURIComponent(this.id)}/events${this.working.seq ? `?after=${this.working.seq}` : ''}`);
    this.source = source;
    source.onopen = () => {
      this.stream = 'live';
      this.frame.ask();
    };
    source.onerror = () => {
      this.stream = source.readyState === CLOSED ? 'closed' : 'lost';
      this.frame.ask();
    };
    source.addEventListener(STREAM_EVENT, (message) => {
      const event = parseEvent(message.data);
      if (!event) return;
      this.working = fold(this.working, event);
      this.stream = 'live';
      this.frame.ask();
    });
  }

  private disconnect(): void {
    this.source?.close();
    this.source = undefined;
    this.frame.cancel();
    this.stream = 'opening';
    this.shown = this.held();
  }

  readonly subscribe = (tell: () => void): (() => void) => {
    this.readers.add(tell);
    if (this.readers.size === 1) this.connect();
    return () => {
      this.readers.delete(tell);
      if (this.readers.size === 0) this.disconnect();
    };
  };

  readonly read = (): Held => this.shown;
}

/** The hub's stream, with this page's way in; a page that can open none gets one that stays shut. */
const browserSource: OpenSource = (url) => openStream(url) ?? { onopen: null, onerror: null, readyState: 2, addEventListener: () => undefined, close: () => undefined };

/** The conversations in memory, oldest first. */
export class Conversations {
  private readonly stores = new Map<string, ConversationStore>();

  constructor(private readonly open: OpenSource = browserSource) {}

  /** The store for a conversation, made on first ask and moved to the front on every ask. */
  of(id: string, summary?: ConversationSummary): ConversationStore {
    let store = this.stores.get(id);
    if (store) {
      this.stores.delete(id);
      if (summary) store.learn(summary);
    } else store = new ConversationStore(id, this.open, summary);
    this.stores.set(id, store);
    for (const old of this.stores.keys()) {
      if (this.stores.size <= REMEMBERED) break;
      if (old !== id) this.stores.delete(old);
    }
    return store;
  }

  /** Forgets a conversation, such as one that was deleted. */
  forget(id: string): void {
    this.stores.delete(id);
  }
}

/** The conversations this tab holds. */
export const conversations = new Conversations();

const NOTHING = (): (() => void) => () => undefined;
const NONE = (): undefined => undefined;

/** A conversation, kept current while the caller is mounted; nothing for no id. */
export function useConversation(id: string | null, summary?: ConversationSummary, from: Conversations = conversations): Held | undefined {
  const store = id === null ? undefined : from.of(id, summary);
  return useSyncExternalStore<Held | undefined>(store?.subscribe ?? NOTHING, store?.read ?? NONE, store?.read ?? NONE);
}
