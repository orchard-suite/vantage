/**
 * The turns agents took on an item (VAN-5017): each stretch one of them
 * held it, from the claim that began it to its end. A claim counts whoever wrote it: the hub claims an item for the run
 * it starts. A run that lost its claim and took it back is one turn, and so
 * is one that claims what it holds. Pure over
 * the item's claims and releases.
 */
import type { EventData } from '../tracking/state.ts';

/** A claim or a release, as the item's log holds it. */
export interface TurnEvent {
  readonly at: string;
  readonly actorId?: string | null;
  readonly agentId?: string | null;
  readonly run?: string | null;
  readonly data: EventData;
}

export interface Turn {
  readonly from: string;
  /** Absent while it still goes. */
  readonly to?: string;
  readonly run?: string;
}

export interface AgentTurns {
  /** Newest first. */
  readonly turns: readonly Turn[];
  /** How long the ended ones took together, in minutes. */
  readonly minutes: number;
}

/** The time a turn took, in minutes: at least one. */
export const turnMinutes = (t: Turn): number => (t.to ? Math.max(1, Math.round((Date.parse(t.to) - Date.parse(t.from)) / 60_000)) : 0);

/** The turns in a log of claims and releases, oldest first; `held` says an agent holds the item now. */
export function turnsOf(events: readonly TurnEvent[], held: boolean): AgentTurns | undefined {
  const turns: { from: string; to?: string; run?: string }[] = [];
  let open = false;
  for (const e of events) {
    const last = turns.at(-1);
    if (e.data.type === 'claimed' && (e.data.agentId ?? e.agentId)) {
      const run = e.data.run ?? e.run ?? undefined;
      // A claim taken back goes on with the turn that lost it, and a claim on what the run holds goes on with that.
      if ((e.data.back || open) && last && run && last.run === run) delete last.to;
      else {
        if (open && last) last.to = e.at;
        turns.push({ from: e.at, ...(run ? { run } : {}) });
      }
      open = true;
    } else if (e.data.type === 'released' && open && last) {
      last.to = e.at;
      open = false;
    }
  }
  if (!turns.length) return undefined;
  // A claim that ended with no release in the log took no time anyone can name.
  if (open && !held) turns.at(-1)!.to = turns.at(-1)!.from;
  return { turns: turns.reverse(), minutes: turns.reduce((n, t) => n + turnMinutes(t), 0) };
}
