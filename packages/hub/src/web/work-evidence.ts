/**
 * What an item page says about where the item stands (VAN-3059, VAN-2031):
 * where its commits went, as rows (each release, branch, deployment, and
 * pipeline whose tests passed that carried one, and each commit that
 * landed and nothing has carried yet, newest first), and the approvals the reader may not make and
 * why.
 */
import type { LifecycleMove } from '@vantage/model';
import { parseCarrierTarget, parseCommitTarget, parseReleaseTarget } from '../tracking/commit-target.ts';
import { approvalBar, mayMake, shapedMoves, type Caller, type Members } from '../tracking/gate.ts';
import type { KindDef } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';

export interface EvidenceRow {
  /** What carried the commit; `landed` when nothing has yet. */
  readonly kind: 'release' | 'branch' | 'deployed' | 'tested' | 'landed';
  readonly name: string;
  readonly repository: string;
  readonly sha: string;
  readonly at: string;
}

/** The item's evidence rows from its proof links, newest first. */
export function evidenceRows(links: ItemState['links']): EvidenceRow[] {
  const out: EvidenceRow[] = [];
  for (const l of links) {
    if (l.rel !== 'proof') continue;
    const r = parseReleaseTarget(l.target);
    if (r) out.push({ kind: 'release', name: r.tag, repository: r.repository, sha: r.sha, at: r.at });
    for (const kind of ['branch', 'deployed', 'tested'] as const) {
      const c = parseCarrierTarget(kind, l.target);
      if (c) out.push({ kind, name: c.name, repository: c.repository, sha: c.sha, at: c.at });
    }
  }
  const carried = new Set(out.map((x) => `${x.repository}@${x.sha}`));
  for (const l of links) {
    const c = l.rel === 'proof' ? parseCommitTarget(l.target) : undefined;
    if (c && !carried.has(`${c.repository}@${c.sha}`)) out.push({ kind: 'landed', name: '', repository: c.repository, sha: c.sha, at: c.at });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export interface Barred {
  readonly label: string;
  readonly why: string;
}

/** Approvals out of where the item stands that the reader's role would let them make, but VAN-2031 does not. */
export function barredApprovals(def: KindDef, item: ItemState, caller: Caller, members: Members): Barred[] {
  const out: Barred[] = [];
  for (const m of shapedMoves(def, caller).filter((x: LifecycleMove) => x.from === item.state && x.approval)) {
    const why = approvalBar(m, item, caller);
    if (!why) continue;
    // Only a move the reader's role would open otherwise: say nothing of moves that were never theirs.
    if (!mayMake({ ...m, approval: false }, item, caller, members)) continue;
    out.push({ label: m.label ?? `to ${m.to}`, why });
  }
  return out;
}

export const WORK_EVIDENCE_CSS = `
.work-evidence{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.work-evidence li{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.work-evidence span,.work-evidence time{color:var(--muted);font-size:var(--fs-m)}
.work-barred{margin:0 0 8px;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
`;

/** Where its commits went, in a few words, for the fold that holds them. */
export function commitsSays(evidence: readonly EvidenceRow[]): string | undefined {
  const shas = new Set(evidence.map((x) => x.sha)).size;
  if (!shas) return undefined;
  const releases = evidence.filter((x) => x.kind === 'release');
  const released = new Set(releases.map((x) => x.sha)).size;
  return released === shas ? `All released in ${releases[0]!.name}` : released ? `${shas} landed, ${released} released` : `${shas} landed, none released yet`;
}
