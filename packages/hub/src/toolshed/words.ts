/**
 * The names an estate's shed may use, as the hub knows them: what
 * `toolshed shed check` holds the file to before it lands, so a file that
 * names a layer nobody wrote never does, and what `toolshed shed chart`
 * writes the org chart from, for an entry that sits where the chart has it.
 */
import type { AppContext } from '../context.ts';
import { scopeRows, type Scope } from '../scopes/repo.ts';
import { liveDomains } from '../sprout/layers.ts';
import { personas } from '../sprout/personas.ts';
import { agentTemplates } from '../templates/store.ts';

/** What a unit is called in the shed: its name, or its id where two share one. */
export function unitNames(scopes: readonly Pick<Scope, 'id' | 'name'>[]): Map<string, string> {
  const times = new Map<string, number>();
  for (const s of scopes) times.set(s.name, (times.get(s.name) ?? 0) + 1);
  return new Map(scopes.map((s) => [s.id, times.get(s.name) === 1 ? s.name : s.id]));
}

export interface StackWords {
  readonly layers: readonly string[];
  readonly personas: readonly string[];
  readonly templates: readonly string[];
  readonly units: Readonly<Record<string, { readonly under?: string }>>;
}

export async function stackWords(ctx: AppContext, orgId: string): Promise<StackWords> {
  const [layers, styles, templates, scopes] = await Promise.all([liveDomains(ctx.dbRead, orgId), personas(ctx.dbRead, orgId), agentTemplates(ctx.dbRead, orgId), scopeRows(ctx.dbRead, orgId)]);
  const called = unitNames(scopes);
  return {
    layers: [...layers].flatMap(([name, l]) => (l.text.trim() ? [name] : [])).sort(),
    personas: styles.filter((x) => x.active).map((x) => x.name),
    templates: templates.map((x) => x.name),
    units: Object.fromEntries(scopes.map((s) => [called.get(s.id)!, s.parent && called.has(s.parent) ? { under: called.get(s.parent)! } : {}])),
  };
}
