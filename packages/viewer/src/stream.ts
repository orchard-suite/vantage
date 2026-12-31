/**
 * The document's live stream, for as long as the mount lasts. What it
 * watches may change while it is open (a note on a board becomes an item of
 * a kind it did not watch), and then it opens again with the new address;
 * whoever listens hears one stream throughout.
 */
import { atEnd } from './life.ts';

/** The hub's own names for what it sends beside plain messages. */
const NAMED = ['open', 'message', 'items', 'presence'] as const;

export class LiveStream extends EventTarget {
  private source: EventSource | undefined;
  private url: string | undefined;

  constructor() {
    super();
    atEnd(() => this.source?.close());
  }

  /** Opens the stream at an address, or opens it again when the address is another. */
  watch(url: string): void {
    if (url === this.url) return;
    this.url = url;
    this.source?.close();
    const es = (this.source = new EventSource(url));
    for (const name of NAMED) es.addEventListener(name, (e) => this.dispatchEvent(new MessageEvent(name, { data: (e as MessageEvent<string>).data })));
  }
}
