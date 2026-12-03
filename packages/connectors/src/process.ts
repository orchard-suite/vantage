/**
 * What a process says of itself to the hub's load ledger (VAN-3107): its
 * memory now, its container's memory limit where it can read one, and the
 * CPU it used since it last said. The hub samples its own processes with
 * this, and the connector pool sends its own with each lease and renewal.
 */
import { readFileSync } from 'node:fs';

export interface ProcessSample {
  readonly rss: number;
  readonly cpuMs: number;
  readonly limit?: number | undefined;
}

/** The memory the process's container may use, when the process can read it: cgroup v2, then v1. */
export function memoryLimit(read: (path: string) => string = (p) => readFileSync(p, 'utf8')): number | undefined {
  for (const path of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const n = Number(read(path).trim());
      // v1 answers a page-aligned near-maximum when there is no limit.
      if (Number.isFinite(n) && n > 0 && n < 2 ** 60) return n;
    } catch {
      // Not in a container, or not this cgroup version.
    }
  }
  return undefined;
}

/** A sampler of this process; each call answers its memory now and the CPU it used since the last call. */
export function processSampler(): () => ProcessSample {
  let last = process.cpuUsage();
  const limit = memoryLimit();
  return () => {
    const now = process.cpuUsage();
    const cpuMs = (now.user - last.user + now.system - last.system) / 1000;
    last = now;
    return { rss: process.memoryUsage().rss, cpuMs, ...(limit ? { limit } : {}) };
  };
}
