/**
 * The states, labels, and kinds a query's text names, in every branch of
 * its alternatives: what a setup reader checks against a kind's save. A
 * text that does not read as a query names nothing.
 */
import { parseQuery, type QueryBranch } from '../tracking/query.ts';
import { STATE_CLASSES } from '@vantage/model';

export interface QueryNames {
  readonly states: ReadonlySet<string>;
  readonly labels: ReadonlySet<string>;
  readonly kinds: ReadonlySet<string>;
}

const words = (v: string): string[] =>
  v
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean);

export function queryNames(text: string): QueryNames {
  const states = new Set<string>();
  const labels = new Set<string>();
  const kinds = new Set<string>();
  const walk = (b: QueryBranch): void => {
    for (const c of b.clauses) {
      if (c.field === 'state') for (const w of words(c.value)) if (w !== 'open' && !(STATE_CLASSES as readonly string[]).includes(w)) states.add(w);
      if (c.field === 'label') {
        const name = c.value.slice(0, c.value.indexOf('=')).trim();
        if (name) labels.add(name);
      }
      if (c.field === 'kind' && !c.not) for (const w of words(c.value)) kinds.add(w);
    }
    for (const alts of b.any ?? []) for (const a of alts) walk(a);
  };
  try {
    walk(parseQuery(text));
  } catch {
    // A query that no longer reads names nothing a save could break.
  }
  return { states, labels, kinds };
}

/** Why a query that names these no longer stands on a kind that lost the states and labels given, or undefined. */
export function queryBreak(names: QueryNames, taken: { readonly states: readonly string[]; readonly labels: readonly string[] }): string | undefined {
  const states = taken.states.filter((s) => names.states.has(s));
  const labels = taken.labels.filter((l) => names.labels.has(l));
  const parts = [...(states.length ? [`state ${states.join(', ')}`] : []), ...(labels.length ? [`field ${labels.join(', ')}`] : [])];
  return parts.length ? `its query names ${parts.join(' and ')}` : undefined;
}
