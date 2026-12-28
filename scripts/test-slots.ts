/**
 * A pool of places every checkout on one machine shares: the test
 * processes of `bun run test`, and the one place of the landing line
 * (`turn.ts`). A run takes a slot before it starts its work and gives it
 * back when the work ends, so all the runs together never hold more than
 * the pool has.
 *
 * A slot is a file in a directory every checkout shares, made with a hard
 * link so only one run can make it. It names the run's process id, and the
 * run touches it while it holds it. A slot whose run is gone, or that has not
 * been touched for a while (its process id now names another program), is
 * taken back.
 *
 * A free slot goes to the waiting run that holds the fewest, so a run of one
 * file starts beside a run of the whole suite and never behind it. A waiting
 * run says so with a ticket, a file beside the slots that names when it began
 * to wait and its process id, and touches it each time it looks.
 */
import { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** A ticket nobody touched this long is left by a run that stopped looking. */
const TICKET_STALE_MS = 30_000;
const TICKET = /^wait-(\d+)-(\d+)-[0-9a-f-]+$/;

/** A run that waits for a slot. */
export interface Waiting {
  /** The ticket's file name. */
  readonly ticket: string;
  /** The run's process id, as its slots name it. */
  readonly run: string;
  /** When it began to wait. */
  readonly since: number;
}

/** The runs that wait, in the order the next free slots go to them. */
function inOrder(waiting: readonly Waiting[], held: ReadonlyMap<string, number>): Waiting[] {
  const has = (w: Waiting): number => held.get(w.run) ?? 0;
  return [...waiting].sort((a, b) => has(a) - has(b) || a.since - b.since || a.ticket.localeCompare(b.ticket));
}

/** The waiting run the next free slot goes to: the one that holds the fewest slots, then the one that has waited longest. */
export function nextUp(waiting: readonly Waiting[], held: ReadonlyMap<string, number>): Waiting | undefined {
  return inOrder(waiting, held)[0];
}

export interface SlotOptions {
  /** A held slot untouched this long is taken back. Infinity frees a slot only when its run is gone, for a run that blocks while it holds it. */
  readonly staleMs?: number;
  /** How often a waiting run looks for a free slot. */
  readonly pollMs?: number;
  /** When this pool began to wait, for one that keeps the place an earlier run had. Now, unless it is given. */
  readonly since?: number;
  /** Called once, the first time this pool has to wait. */
  readonly onWait?: () => void;
  /** Called with how many are ahead, those at work and those who wait, each time that changes while this pool waits. */
  readonly onPlace?: (ahead: number) => void;
}

export class Slots {
  private readonly held = new Set<number>();
  private readonly staleMs: number;
  private readonly pollMs: number;
  private readonly since: number | undefined;
  private readonly onWait: (() => void) | undefined;
  private readonly onPlace: ((ahead: number) => void) | undefined;
  private place: number | undefined;
  private readonly beat: ReturnType<typeof setInterval> | undefined;
  private readonly queue: ((slot: number) => void)[] = [];
  private ticket: string | undefined;
  private pumping = false;
  private waited = false;

  constructor(
    private readonly dir: string,
    private readonly size: number,
    options: SlotOptions = {},
  ) {
    this.staleMs = options.staleMs ?? 60_000;
    this.pollMs = options.pollMs ?? 50;
    this.since = options.since;
    this.onWait = options.onWait;
    this.onPlace = options.onPlace;
    mkdirSync(dir, { recursive: true });
    this.beat = Number.isFinite(this.staleMs) ? setInterval(() => this.touch(), this.staleMs / 4) : undefined;
    this.beat?.unref();
  }

  /** Runs `work` once a slot is free, and gives the slot back when it ends. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    const slot = await this.take();
    try {
      return await work();
    } finally {
      this.give(slot);
    }
  }

  /** Waits for a free slot and holds it. */
  take(): Promise<number> {
    return new Promise((resolve) => {
      this.queue.push(resolve);
      void this.pump();
    });
  }

  /** Hands this run's waiting takes a slot each, in the order they asked, as the pool gives this run its turns. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length > 0) {
        const slot = this.turn();
        if (slot !== undefined) {
          this.queue.shift()?.(slot);
          continue;
        }
        if (!this.waited) {
          this.waited = true;
          this.onWait?.();
        }
        await Bun.sleep(this.pollMs);
      }
    } finally {
      this.pumping = false;
      this.leave();
    }
  }

  /** Claims a free slot when it is this run's turn. */
  private turn(): number | undefined {
    this.ticket ??= `wait-${this.since ?? Date.now()}-${process.pid}-${crypto.randomUUID()}`;
    const mine = join(this.dir, this.ticket);
    const now = new Date();
    try {
      utimesSync(mine, now, now);
    } catch {
      writeFileSync(mine, '');
    }
    const held = new Map<string, number>();
    for (let i = 0; i < this.size; i++) {
      const run = this.holder(this.path(i));
      if (run !== undefined) held.set(run, (held.get(run) ?? 0) + 1);
    }
    const waiting = this.waiting();
    if (nextUp(waiting, held)?.ticket === this.ticket) for (let i = 0; i < this.size; i++) if (!this.held.has(i) && this.claim(i)) return i;
    const ahead = held.size + inOrder(waiting, held).findIndex((w) => w.ticket === this.ticket);
    if (ahead > 0 && ahead !== this.place) this.onPlace?.((this.place = ahead));
    return undefined;
  }

  /** Every run that waits now. A ticket whose run is gone, or stopped looking, is thrown away. */
  private waiting(): Waiting[] {
    const out: Waiting[] = [];
    for (const ticket of readdirSync(this.dir)) {
      const [, since, run] = TICKET.exec(ticket) ?? [];
      if (since === undefined || run === undefined) continue;
      const path = join(this.dir, ticket);
      try {
        if (alive(Number(run)) && Date.now() - statSync(path).mtimeMs <= TICKET_STALE_MS) out.push({ ticket, run, since: Number(since) });
        else rmSync(path, { force: true });
      } catch {
        // Its run took it away between the listing and the look.
      }
    }
    return out;
  }

  /** Stops waiting: this run's ticket goes. */
  private leave(): void {
    if (this.ticket !== undefined) rmSync(join(this.dir, this.ticket), { force: true });
    this.ticket = undefined;
  }

  give(slot: number): void {
    if (!this.held.delete(slot)) return;
    const path = this.path(slot);
    if (this.holder(path) === String(process.pid)) rmSync(path, { force: true });
  }

  /** Gives back every slot this pool holds and stops touching them. */
  close(): void {
    clearInterval(this.beat);
    for (const slot of [...this.held]) this.give(slot);
    this.leave();
  }

  private claim(slot: number): boolean {
    const path = this.path(slot);
    const mine = `${path}.${process.pid}.${crypto.randomUUID()}`;
    writeFileSync(mine, String(process.pid));
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          linkSync(mine, path);
          this.held.add(slot);
          return true;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
          const seen = this.holder(path);
          if (seen === undefined || !this.stale(path, seen)) return false;
          reap(path, seen);
        }
      }
      return false;
    } finally {
      rmSync(mine, { force: true });
    }
  }

  private stale(path: string, holder: string): boolean {
    try {
      if (Date.now() - statSync(path).mtimeMs > this.staleMs) return true;
    } catch {
      return false;
    }
    return !alive(Number(holder));
  }

  private touch(): void {
    const now = new Date();
    for (const slot of this.held) {
      try {
        utimesSync(this.path(slot), now, now);
      } catch {
        // Taken back while this run was stopped; giving it back is then a no-op.
      }
    }
  }

  private holder(path: string): string | undefined {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return undefined;
    }
  }

  private path(slot: number): string {
    return join(this.dir, `slot-${slot}`);
  }
}

/** Removes a stale slot, unless another run reaped it and a live one claimed it in the moment between. */
function reap(path: string, seen: string): void {
  const aside = `${path}.${process.pid}.reap`;
  try {
    renameSync(path, aside);
  } catch {
    return;
  }
  try {
    if (readFileSync(aside, 'utf8') !== seen) linkSync(aside, path);
  } catch {
    // Someone holds the slot again; the claim moved aside is theirs to lose.
  }
  rmSync(aside, { force: true });
}

function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
