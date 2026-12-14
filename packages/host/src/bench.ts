/**
 * The suite's side of a wire: it sends commands as the hub would, keeps
 * every frame the host sends back, and waits for the one a case needs. A
 * line that is not a frame of the contract fails the case that was
 * running when it came.
 */
import { encode, isEvent, isHello, isReply, parseFromHost, type Command, type EventFrame, type Hello, type HostEvent, type Reply } from './contract.ts';
import type { Wire } from './wire.ts';

/** A case failed: what the host did, against what the contract says. */
export class Failed extends Error {}

export function expect(holds: boolean, why: string): asserts holds {
  if (!holds) throw new Failed(why);
}

/** A command without its id: the bench numbers each one. */
export type Ask = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

export class Bench {
  private readonly replies = new Map<string, Reply>();
  private readonly events = new Map<string, EventFrame[]>();
  private hello: Hello | undefined;
  private garbage: string | undefined;
  private ended = false;
  private waiting: (() => void)[] = [];
  private ids = 0;

  constructor(
    private readonly wire: Wire,
    /** How long a case waits for a frame before it fails. */
    private readonly waitMs: number,
  ) {
    void this.read();
  }

  private async read(): Promise<void> {
    for await (const line of this.wire.lines) {
      const f = parseFromHost(line);
      if (!f) this.garbage ??= line;
      else if (isHello(f)) this.hello ??= f;
      else if (isReply(f)) this.replies.set(f.re, f);
      else if (isEvent(f)) this.events.set(f.conversation, [...(this.events.get(f.conversation) ?? []), f]);
      this.wake();
    }
    this.ended = true;
    this.wake();
  }

  private wake(): void {
    for (const w of this.waiting.splice(0)) w();
  }

  /** Waits until `find` answers something, and answers it; `what` names it when it never comes. */
  async until<T>(what: string, find: () => T | undefined): Promise<T> {
    const deadline = Date.now() + this.waitMs;
    for (;;) {
      if (this.garbage !== undefined) throw new Failed(`the host wrote a line that is not a frame of the contract: ${this.garbage.slice(0, 200)}`);
      const found = find();
      if (found !== undefined) return found;
      if (this.ended) throw new Failed(`the host ended before ${what}`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Failed(`no ${what} within ${Math.round(this.waitMs / 1000)} seconds`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.waiting.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** The host's first frame. */
  greeted(): Promise<Hello> {
    return this.until('hello', () => this.hello);
  }

  /** Sends a command and answers its reply. */
  async ask(c: Ask): Promise<Reply> {
    const id = `cmd_${++this.ids}`;
    this.wire.send(encode({ ...c, id } as Command));
    return this.until(`reply to ${c.do}`, () => this.replies.get(id));
  }

  /** Sends a line as it is, and answers the reply that names `id`. */
  async raw(line: string, id: string): Promise<Reply> {
    this.wire.send(line);
    return this.until('reply to a frame that is no command', () => this.replies.get(id));
  }

  /** Every event the host sent for a conversation, in the order it came. */
  heard(conversation: string): readonly EventFrame[] {
    return this.events.get(conversation) ?? [];
  }

  /** Waits for a conversation's first event that fits, among those after place `after`. */
  event<K extends HostEvent['kind']>(conversation: string, kind: K, fits: (e: Extract<HostEvent, { kind: K }>) => boolean = () => true, after = 0): Promise<EventFrame & { readonly event: Extract<HostEvent, { kind: K }> }> {
    return this.until(`${kind} event`, () => {
      const found = this.heard(conversation).find((f) => f.n > after && f.event.kind === kind && fits(f.event as Extract<HostEvent, { kind: K }>));
      return found as (EventFrame & { readonly event: Extract<HostEvent, { kind: K }> }) | undefined;
    });
  }

  /** The words a turn said: its text, in order. */
  said(conversation: string, turn: string): string {
    return this.heard(conversation)
      .flatMap((f) => (f.event.kind === 'text' && f.event.turn === turn ? [f.event.delta] : []))
      .join('');
  }

  close(): Promise<void> {
    return this.wire.close();
  }
}
