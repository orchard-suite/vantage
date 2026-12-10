/** A turn's tool calls, by name, and the ones that failed, for the limits and the catalog's counts (ORC-0071 point 12). It keeps names and counts, never what a call sent or answered. */
import { outsideTool } from './usage.ts';

export interface ToolCount {
  readonly calls: number;
  readonly errors: number;
}

export class ToolTally {
  /** Every call the turn made, counting those a copy that ran it before this one made. */
  calls: number;
  errors = 0;
  /** It called a tool outside the hub (VAN-5032). */
  outside = false;
  private readonly names = new Map<string, string>();
  private readonly counts = new Map<string, { calls: number; errors: number }>();

  constructor(before = 0) {
    this.calls = before;
  }

  started(call: string, name: string): void {
    this.calls++;
    this.outside ||= outsideTool(name);
    this.names.set(call, name);
    const c = this.counts.get(name) ?? { calls: 0, errors: 0 };
    c.calls++;
    this.counts.set(name, c);
  }

  ended(call: string, error: boolean): void {
    if (!error) return;
    this.errors++;
    const c = this.counts.get(this.names.get(call) ?? '');
    if (c) c.errors++;
  }

  /** The calls this copy saw, by tool name. */
  byName(): Record<string, ToolCount> {
    return Object.fromEntries(this.counts);
  }
}
