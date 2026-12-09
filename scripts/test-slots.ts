/**
 * The test processes every `bun run test` on one machine shares. Each run
 * sizes its split for the whole machine, so two runs at once (two agents,
 * two worktrees) would each start that many processes. A run takes a slot
 * before it starts a process and gives it back when the process ends, so all
 * the runs together never hold more processes than the pool has slots.
 *
 * A slot is a file in a directory every checkout shares, made with a hard
 * link so only one run can make it. It names the run's process id, and the
 * run touches it while it holds it. A slot whose run is gone, or that has not
 * been touched for a while (its process id now names another program), is
 * taken back.
 */
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SlotOptions {
  /** A held slot untouched this long is taken back. Infinity frees a slot only when its run is gone, for a run that blocks while it holds it. */
  readonly staleMs?: number;
  /** How often a waiting run looks for a free slot. */
  readonly pollMs?: number;
  /** Called once, the first time this pool has to wait. */
  readonly onWait?: () => void;
}

export class Slots {
  private readonly held = new Set<number>();
  private readonly staleMs: number;
  private readonly pollMs: number;
  private readonly onWait: (() => void) | undefined;
  private readonly beat: ReturnType<typeof setInterval> | undefined;
  private waited = false;

  constructor(
    private readonly dir: string,
    private readonly size: number,
    options: SlotOptions = {},
  ) {
    this.staleMs = options.staleMs ?? 60_000;
    this.pollMs = options.pollMs ?? 250;
    this.onWait = options.onWait;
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
  async take(): Promise<number> {
    for (;;) {
      for (let i = 0; i < this.size; i++) if (!this.held.has(i) && this.claim(i)) return i;
      if (!this.waited) {
        this.waited = true;
        this.onWait?.();
      }
      await Bun.sleep(this.pollMs);
    }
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
