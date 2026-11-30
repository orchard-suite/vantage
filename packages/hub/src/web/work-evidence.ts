/**
 * What an item page says about where the item stands (VAN-3059, VAN-2013):
 * the evidence that carried its commits, as rows (each release, branch, and
 * deployment, newest first, on the reader's clock), and the approvals the
 * reader may not make and why. The runs panel mounts beside these rows.
 */
import type { LifecycleMove } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { whenText } from '../day.ts';
import { parseCarrierTarget, parseReleaseTarget } from '../tracking/commit-target.ts';
import { approvalBar, mayMake, type Caller, type Members } from '../tracking/gate.ts';
import type { KindDef } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';

export interface EvidenceRow {
  readonly kind: 'release' | 'branch' | 'deployed';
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
    for (const kind of ['branch', 'deployed'] as const) {
      const c = parseCarrierTarget(kind, l.target);
      if (c) out.push({ kind, name: c.name, repository: c.repository, sha: c.sha, at: c.at });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export interface Barred {
  readonly label: string;
  readonly why: string;
}

/** Approvals out of where the item stands that the reader's role would let them make, but VAN-2013 does not. */
export function barredApprovals(def: KindDef, item: ItemState, caller: Caller, members: Members): Barred[] {
  const out: Barred[] = [];
  for (const m of def.moves.filter((x: LifecycleMove) => x.from === item.state && x.approval)) {
    const why = approvalBar(m, item, caller);
    if (!why) continue;
    // Only a move the reader's role would open otherwise: say nothing of moves that were never theirs.
    if (!mayMake({ ...m, approval: false }, item, caller, members)) continue;
    out.push({ label: m.label ?? `to ${m.to}`, why });
  }
  return out;
}

const KIND_TEXT: Record<EvidenceRow['kind'], string> = { release: 'Released in', branch: 'On branch', deployed: 'Deployed to' };

/** A repository as a person names it: its owner and name, without the forge's host. */
const repoName = (repository: string): string => repository.split('/').slice(-2).join('/');

/** The section that says where the item's commits went: each release, branch, and deployment, on the reader's clock, and the approvals the reader may not make. */
export function standingSection(rows: readonly EvidenceRow[], barred: readonly Barred[]): string {
  const evidence = rows.length
    ? `<ul class="work-evidence">${rows.map((r) => `<li><b>${escapeHtml(KIND_TEXT[r.kind])} ${escapeHtml(r.name)}</b><span title="${escapeHtml(r.repository)}@${escapeHtml(r.sha)}">${escapeHtml(repoName(r.repository))} · <code>${escapeHtml(r.sha.slice(0, 8))}</code></span><time datetime="${escapeHtml(r.at)}">${escapeHtml(whenText(r.at))}</time></li>`).join('')}</ul>`
    : '<p class="none">No commit of it has been released, pushed to a branch, or deployed yet.</p>';
  // Moves barred for one reason share one line: approve and send back are usually barred together.
  const byWhy = new Map<string, string[]>();
  for (const b of barred) byWhy.set(b.why, [...(byWhy.get(b.why) ?? []), b.label]);
  const bars = [...byWhy].map(([why, labels]) => `<p class="work-barred">${labels.map((l) => `<b>${escapeHtml(l)}</b>`).join(' and ')} ${labels.length > 1 ? 'are' : 'is'} not yours to make here: ${escapeHtml(why)}.</p>`).join('');
  return `<section class="work-standing" aria-labelledby="w-ev"><h2 id="w-ev">Where its commits went</h2>${bars}${evidence}</section><div class="work-live" data-runs></div>`;
}

export const WORK_EVIDENCE_CSS = `
.work-evidence{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.work-evidence li{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.work-evidence span,.work-evidence time{color:var(--muted);font-size:var(--fs-m)}
.work-barred{margin:0 0 8px;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.work-live:empty{display:none}
`;
