/**
 * A stream of server-sent events read with fetch, for a page that must send
 * a header EventSource cannot. It keeps EventSource's shape and its manners:
 * it opens, tells `onerror` and tries again when the stream drops, sends the
 * last event's id when it does, and stops for good on a refusal or a close.
 */

/** What the app reads from a stream: EventSource's shape, as much as the app uses. */
export interface EventStream {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  readonly readyState: number;
  addEventListener(type: string, listener: (e: { readonly data: string }) => void): void;
  close(): void;
}

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;
/** How long it waits before it tries again, unless the hub says otherwise. */
const RETRY_MS = 3000;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export class FetchStream implements EventStream {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = CONNECTING;
  private readonly listeners = new Map<string, Set<(e: { readonly data: string }) => void>>();
  private abort = new AbortController();
  private lastId = '';
  private retry = RETRY_MS;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    private readonly fetcher: Fetcher,
  ) {
    void this.connect();
  }

  addEventListener(type: string, listener: (e: { readonly data: string }) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }

  close(): void {
    this.readyState = CLOSED;
    clearTimeout(this.timer);
    this.abort.abort();
  }

  private async connect(): Promise<void> {
    this.abort = new AbortController();
    try {
      const headers: Record<string, string> = { accept: 'text/event-stream' };
      if (this.lastId) headers['last-event-id'] = this.lastId;
      const r = await this.fetcher(this.url, { headers, signal: this.abort.signal });
      if (!r.ok || !r.body) {
        // A refusal is for good, as EventSource treats it.
        this.readyState = CLOSED;
        this.onerror?.();
        return;
      }
      this.readyState = OPEN;
      this.onopen?.();
      await this.read(r.body);
    } catch {
      if (this.readyState === CLOSED) return;
    }
    if (this.readyState === CLOSED) return;
    this.readyState = CONNECTING;
    this.onerror?.();
    if (this.readyState !== CLOSED) this.timer = setTimeout(() => void this.connect(), this.retry);
  }

  private async read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let event = { type: '', data: [] as string[] };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r\n|\r|\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line === '') {
          if (event.data.length) this.dispatch(event.type || 'message', event.data.join('\n'));
          event = { type: '', data: [] };
          continue;
        }
        if (line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const said = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') event.type = said;
        else if (field === 'data') event.data.push(said);
        else if (field === 'id') this.lastId = said;
        else if (field === 'retry' && /^\d+$/.test(said)) this.retry = Number(said);
      }
    }
  }

  private dispatch(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}
