/**
 * The three ways an upstream change sorts (VAN-5042 point 20). T3 Code is
 * read for fixes and ideas, never held to: a fix to a feature Sprout has is
 * ported, a change that helps every user is an idea to weigh, and the rest
 * is not ours. The sort here is a first guess from the commit's subject and
 * the features it touches; a person's judgment in `judged.ts` overrules it.
 */
import type { Commit, Comparison, FeatureStatus } from './compare.ts';
import { JUDGED, type Judgment } from './judged.ts';

export type Sort = 'fix' | 'every-user' | 'not-ours';

export const SORTS: Record<Sort, string> = {
  fix: 'A fix or a security fix to a feature Sprout has',
  'every-user': 'A change that helps every user',
  'not-ours': 'Not ours',
};

/** One upstream commit that touched the chat since a file here matched it, with the features it touched. */
export interface Change {
  readonly commit: Commit;
  readonly features: readonly FeatureStatus[];
  /** The sort: a person's, when judged, else the guess. */
  readonly sort: Sort;
  readonly judged?: Judgment;
}

/** Scopes that build T3's own host: its desktop shell, its phone app, and what it tries behind Labs. */
const HOST_SCOPES = /^(desktop|mobile|labs|server|cli|marketing)$/;
/** Types that change nothing a person sees. */
const QUIET_TYPES = /^(chore|test|ci|docs|build|style|refactor)$/;
const FIX_TYPES = /^(fix|perf|revert|security)$/;
const SECURITY = /\b(security|vulnerab\w*|xss|injection|csp|sanitiz\w*)\b/i;

/** What the subject says: its type and its scopes. */
function parseSubject(subject: string): { type: string; scopes: string[] } {
  const m = /^(\w+)!?(?:\(([^)]*)\))?!?:/.exec(subject);
  return { type: (m?.[1] ?? '').toLowerCase(), scopes: (m?.[2] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) };
}

/** A feature Sprout builds for every person: here or begun, and neither skipped nor kept only for people who write code. */
const ours = (f: FeatureStatus): boolean => f.state !== 'skipped' && !f.coders;

/** The first guess at a commit's sort, from its subject and the features it touched. */
export function guessSort(subject: string, features: readonly FeatureStatus[]): Sort {
  const { type, scopes } = parseSubject(subject);
  if (QUIET_TYPES.test(type)) return 'not-ours';
  if (scopes.length && scopes.every((s) => HOST_SCOPES.test(s))) return 'not-ours';
  if (features.length && !features.some(ours)) return 'not-ours';
  const fix = FIX_TYPES.test(type) || SECURITY.test(subject);
  if (fix && features.some((f) => ours(f) && f.state !== 'missing')) return 'fix';
  return 'every-user';
}

/** The judgment a person wrote for a commit, by the start of its sha. */
export function judgmentOf(sha: string, judged: readonly Judgment[] = JUDGED): Judgment | undefined {
  return judged.find((j) => sha.startsWith(j.sha));
}

/**
 * Every upstream commit since a file here matched it, once, with each feature
 * it touched and its sort, newest first. A feature we lack has nothing to
 * match, so its commits show in what moved since the last run instead.
 */
export function changesOf(c: Comparison, judged: readonly Judgment[] = JUDGED): Change[] {
  const by = new Map<string, { commit: Commit; features: Map<string, FeatureStatus> }>();
  const add = (commit: Commit, feature: FeatureStatus | undefined): void => {
    const at = by.get(commit.sha) ?? { commit, features: new Map<string, FeatureStatus>() };
    if (feature) at.features.set(feature.id, feature);
    by.set(commit.sha, at);
  };
  for (const f of c.features) if (f.state === 'have') for (const commit of f.changes) add(commit, f);
  for (const p of c.ports) {
    if (p.kind !== 'behind') continue;
    const owners = c.features.filter((f) => f.files.includes(p.upstream));
    for (const commit of p.commits) {
      add(commit, undefined);
      for (const f of owners) add(commit, f);
    }
  }
  return [...by.values()]
    .map(({ commit, features }) => {
      const list = [...features.values()];
      const j = judgmentOf(commit.sha, judged);
      return { commit, features: list, sort: j?.sort ?? guessSort(commit.subject, list), ...(j ? { judged: j } : {}) };
    })
    .sort((a, b) => b.commit.date.localeCompare(a.commit.date));
}
