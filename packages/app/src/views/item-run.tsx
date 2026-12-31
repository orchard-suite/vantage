/**
 * Starts work in the order it runs (VAN-5063): a part with the parts it
 * waits for, or an epic with everything it needs. Each gets a go of its
 * own, the same Start an item's own page sends.
 */
import { readStart, useStarted } from '../lib/started.ts';
import { useState } from 'react';
import type { StartWarning } from '../../../hub/src/tracking/start.ts';
import { useWrite } from '../lib/write.ts';

export function useChain(): { /** Answers whether all of it started. */ readonly start: (goals: readonly string[], said?: readonly StartWarning[]) => Promise<boolean>; readonly busy: boolean; readonly error: string | null } {
  const w = useWrite();
  const started = useStarted();
  const [busy, setBusy] = useState(false);
  // The first that cannot start stops the rest, which wait for it. What the reader started a moment ago needs no second go, and a builder on another part of the same epic, or a wait on what this starts first, is what starting several means: each keeps its waits, and starts by itself once they end. What the reader read before the press is `said`.
  const start = async (goals: readonly string[], said: readonly StartWarning[] = []): Promise<boolean> => {
    setBusy(true);
    try {
      for (const goal of goals) {
        const a = await readStart(goal).catch(() => null);
        const known = !!a?.warnings.length && a.warnings.every((x) => x.id === 'parent' || x.id === 'waits' || said.some((s) => s.id === x.id && s.about.key === x.about.key));
        if (!(await w.run('PUT', '/api/v1/items', { item: goal, start: known ? 'after' : true }, () => started(goal)))) return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  };
  return { start, busy: busy || w.busy, error: w.error };
}
