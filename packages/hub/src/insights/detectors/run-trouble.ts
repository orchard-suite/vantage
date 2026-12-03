/**
 * An agent's runs failing or lapsing again and again on one item: three
 * or more runs since the item last moved that lapsed before they finished
 * or finished with no proof. `tallyRuns` counts them from the item's
 * events.
 */
import type { Detector, Finding } from '../detector.ts';

/** How many runs that came to nothing make a finding. */
export const TROUBLE_RUNS = 3;

/** One event of an item, as the tally reads it. */
export interface RunEvent {
  readonly type: 'claimed' | 'ran' | 'released' | 'moved';
  readonly at: string;
  /** The agent that made it, or the agent a claim names. */
  readonly agent: string | null;
  readonly run?: string;
  /** For a run record: how many pieces of proof it named. */
  readonly proof?: number;
  /** For a claim: when it ends. */
  readonly until?: string;
}

/**
 * Counts, per agent, the runs since the item last moved that came to
 * nothing: a claim another run took over, let go of, or left to lapse with
 * no run record, and a run record that named no proof.
 */
export function tallyRuns(events: readonly RunEvent[], now: string): Map<string, { lapsed: number; failed: number }> {
  const out = new Map<string, { lapsed: number; failed: number }>();
  const add = (agent: string, k: 'lapsed' | 'failed'): void => {
    const t = out.get(agent) ?? { lapsed: 0, failed: 0 };
    t[k] += 1;
    out.set(agent, t);
  };
  let open: { agent: string; run: string; until: string; recorded: boolean } | undefined;
  const close = (): void => {
    if (open && !open.recorded) add(open.agent, 'lapsed');
    open = undefined;
  };
  for (const e of events) {
    if (e.type === 'moved') {
      open = open ? { ...open, recorded: true } : undefined;
      out.clear();
      continue;
    }
    if (e.type === 'claimed') {
      if (open && open.run === e.run) continue;
      close();
      if (e.agent) open = { agent: e.agent, run: e.run ?? '', until: e.until ?? e.at, recorded: false };
      continue;
    }
    if (e.type === 'ran' && e.agent) {
      if ((e.proof ?? 0) === 0) add(e.agent, 'failed');
      if (open?.agent === e.agent) open = { ...open, recorded: true };
      continue;
    }
    if (e.type === 'released' && open) close();
  }
  if (open && open.until < now) close();
  return out;
}

export const runTrouble: Detector = {
  id: 'run-trouble',
  about: 'an agent keeps failing on one item',
  detect(f) {
    const out: Finding[] = [];
    for (const r of f.runs) {
      const n = r.lapsed + r.failed;
      if (n < TROUBLE_RUNS) continue;
      out.push({
        subject: `${r.item}:${r.agent}`,
        scope: r.scope,
        title: `${r.agent} failed ${n} times on ${r.item}`,
        lead: 'The agent keeps taking this item and getting nothing done. It may need clearer steps, or a person.',
        severity: n >= TROUBLE_RUNS * 2 ? 'high' : 'medium',
        evidence: [
          { line: `${r.lapsed} time${r.lapsed === 1 ? '' : 's'} it stopped without saying what it did`, address: `${r.item}#history` },
          { line: `${r.failed} time${r.failed === 1 ? '' : 's'} it finished with nothing to show`, address: `${r.item}#history` },
        ],
        facts: { item: r.item, agent: r.agent, runs: n },
      });
    }
    return out;
  },
};
