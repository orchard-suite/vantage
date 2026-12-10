/**
 * Who sets the rules, the Organization room's tab (VAN-3091), as the app draws it:
 * the scope tree with each domain a scope hands out and each scope that
 * takes its house lines from somewhere other than its parent (VAN-3092).
 * Who may change a scope changes it here: a preview names the lines that
 * would come into or leave each scope and the editions that would change,
 * Save makes it, and each batch in the history undoes in one act. An admin
 * makes a home for a department that has none (VAN-3093). Org readers read
 * it.
 */
import type { GovernanceView } from '../scopes/governance-write.ts';
import type { Scope } from '../scopes/repo.ts';
import { plural } from './library.ts';

export interface GovScope {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly depth: number;
  readonly open: boolean;
  /** The scope it takes house lines from beside its parent, by name. */
  readonly rulesFrom?: string;
  /** The id the editor's choice starts at: the scope it takes house lines from, or none for its parent. */
  readonly rulesFromId: string;
  /** Its parent's name, for the choice that keeps it. */
  readonly parent?: string;
  readonly topics?: string;
  readonly hands: readonly { readonly topic: string; readonly to: string; readonly applies?: string }[];
  readonly home?: { readonly name: string; readonly href: string };
  /** An admin may make it a home: it is of a kind that gets one and has none. */
  readonly makeHome: boolean;
  /** The reader may change it. */
  readonly governs: boolean;
}

export interface GovModel {
  readonly readOnly: boolean;
  readonly scopes: readonly GovScope[];
  /** Every scope, for the editor's choices. */
  readonly options: readonly { readonly id: string; readonly name: string }[];
  readonly history: readonly { readonly batch: string; readonly at: string; readonly by: string; readonly changes: string; readonly undoes: boolean }[];
  /** The reader may undo a batch. */
  readonly undo: boolean;
}

/** Each scope's depth under the roots, for the tree's indent. */
function depths(scopes: readonly Scope[]): Map<string, number> {
  const byId = new Map(scopes.map((s) => [s.id, s]));
  const out = new Map<string, number>();
  const depth = (s: Scope, seen = new Set<string>()): number => {
    if (out.has(s.id)) return out.get(s.id)!;
    const up = s.parent !== undefined && byId.has(s.parent) && !seen.has(s.parent) ? depth(byId.get(s.parent)!, new Set([...seen, s.id])) + 1 : 0;
    out.set(s.id, up);
    return up;
  };
  for (const s of scopes) depth(s);
  return out;
}

export function governanceModel(v: GovernanceView): GovModel {
  const nameOf = (id: string): string => v.scopes.find((s) => s.id === id)?.name ?? id;
  const d = depths(v.scopes);
  const governs = new Set(v.governs);
  return {
    readOnly: !v.governs.length,
    scopes: v.scopes.map((s) => {
      const count = Object.keys(s.topics).length;
      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        depth: d.get(s.id) ?? 0,
        open: !!(count || s.rulesFrom || s.home),
        ...(s.rulesFrom !== undefined ? { rulesFrom: nameOf(s.rulesFrom) } : {}),
        rulesFromId: s.rulesFrom ?? '',
        ...(s.parent ? { parent: nameOf(s.parent) } : {}),
        ...(count ? { topics: `hands out ${plural(count, 'topic')}` } : {}),
        hands: Object.entries(s.topics).map(([topic, g]) => ({ topic: g.name ? `${g.name} (${topic})` : topic, to: `to ${g.owner !== undefined ? nameOf(g.owner) : `workspace ${g.workspace}`}${g.steward ? `, lead ${g.steward}` : ''}`, ...(g.applies ? { applies: `Applies ${g.applies}` } : {}) })),
        ...(s.home !== undefined ? { home: { name: s.home, href: `/scopes/${encodeURIComponent(s.id)}` } } : {}),
        makeHome: s.home === undefined && v.admin && v.homeKinds.includes(s.kind),
        governs: governs.has(s.id),
      };
    }),
    options: v.scopes.map((s) => ({ id: s.id, name: s.name })),
    history: v.history.map((h) => ({ batch: h.batch, at: h.at.toISOString(), by: h.by, changes: h.changes.join('; '), undoes: h.undoes !== undefined })),
    undo: v.governs.length > 0,
  };
}
