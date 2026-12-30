/**
 * What a mirror's dashboards need to read a Jira filter over every kind
 * its tickets become (VAN-3175 point 7). A board shows one kind; a tile
 * shows the project, whose kinds may name one status by different states.
 * So a status is translated only when its states, as a query reads them
 * (`state: done` is every state of that class), hold that status alone in
 * each kind. A status that shares one is left unclear, never guessed. Pure.
 */
import type { SetupDashboards, TrackerSetup } from '@vantage/connectors';
import { STATE_CLASSES } from '@vantage/model';
import type { Mapping } from '../tracking/import-map.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { JqlPlace } from './jql.ts';
import type { TilePlace } from './mirror-tiles.ts';
import type { Workflow } from './mirror-workflow.ts';

export interface Placed {
  /** Every kind the mapping places tickets into. */
  readonly placed: readonly KindRow[];
  /** A kind that holds the tracker's statuses was not drawn this run, so its states say nothing sure of them. */
  readonly undrawn: boolean;
  /** Those whose workflow this run read, each as it stands now. */
  readonly flows: readonly { readonly kind: KindRow; readonly w: Workflow }[];
  readonly mapping: Mapping;
  readonly labels: NonNullable<JqlPlace['labels']>;
}

const SEVERAL = ['labels', 'components', 'fix versions', 'affects versions'];

/** The states that name exactly these statuses in every kind, or undefined when some state also holds another. */
function statesFor(ids: ReadonlySet<string>, flows: Placed['flows']): string[] | undefined {
  const words = new Set(flows.flatMap(({ w }) => [...w.stateOf].flatMap(([id, state]) => (ids.has(id) ? [state] : []))));
  const exact = flows.every(({ kind, w }) => {
    const classes = new Map(kind.definition.states.map((s) => [s.id, s.class]));
    // A word that is a class names every state of that class.
    const named = (state: string): boolean => words.has(state) || (words.has(classes.get(state) ?? '') && (STATE_CLASSES as readonly string[]).includes(classes.get(state) ?? ''));
    return [...w.stateOf].every(([id, state]) => ids.has(id) || !named(state));
  });
  return exact ? [...words] : undefined;
}

export function tilePlace(project: string, setup: TrackerSetup, dashboards: SetupDashboards, at: Placed): TilePlace {
  const states = new Map<string, string>();
  const unclear = new Set<string>();
  const byName = new Map<string, Set<string>>();
  for (const s of setup.statuses) (byName.get(s.name.toLowerCase()) ?? byName.set(s.name.toLowerCase(), new Set()).get(s.name.toLowerCase())!).add(s.id);
  for (const [name, ids] of byName) {
    const words = !at.undrawn ? statesFor(ids, at.flows) : undefined;
    if (words?.length) states.set(name, words.join(','));
    else unclear.add(name);
  }
  const categories = new Map<string, readonly string[]>();
  for (const c of ['not-started', 'in-progress', 'done']) {
    const words = !at.undrawn ? statesFor(new Set(setup.statuses.filter((s) => s.class === c).map((s) => s.id)), at.flows) : undefined;
    if (words) categories.set(c, words);
  }
  const labels = new Map(at.labels);
  const type = labels.get('issue type');
  if (type) for (const name of ['issuetype', 'type']) labels.set(name, type);
  return {
    jql: { project, alias: [dashboards.project.id, dashboards.project.name], states, unclear, categories, people: at.mapping.people, labels },
    projectId: dashboards.project.id,
    items: `kind: ${at.placed.map((k) => k.address).join(',')}`,
    assignee: at.mapping.owner?.toLowerCase() === 'assignee',
    several: new Set([...SEVERAL, ...(setup.fields ?? []).filter((f) => f.several).flatMap((f) => [f.id.toLowerCase(), f.name.toLowerCase()])]),
  };
}
