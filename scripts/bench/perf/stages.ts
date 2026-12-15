/**
 * A twin's bench goes through sizes in steps (VAN-0018): 1x, the 10M goal,
 * and 10x, each measured on its own, and a larger one only once 1x passes. The twin keeps where it stands
 * in its own database, in the `bench` schema, so a later job picks up from
 * there, and a point the twin was saved at (DEV-3005) carries it too.
 *
 * Production's shape is counted once, before the bench writes anything, so
 * a fill never counts its own padding. The first fill is the crew: the
 * people the bench acts as, with the share of the census they own. Each
 * later fill adds whole replicas of the census.
 */
import type { Built } from '../../scenario/fill.ts';
import { totals, type Shape } from '../../scenario/shape.ts';
import type { Manifest } from './manifest.ts';

/** How many made-up people the bench acts as at the smallest size; a level of more people shares them. */
export const CREW = 20;

export interface Stage {
  readonly name: string;
  /** Whole replicas of the census added on top of the copy and its crew. */
  readonly replicas: number;
}

export interface BenchState {
  /** Production's shape, counted before the bench wrote anything. */
  readonly shape: Shape;
  /** The stage the twin holds; empty before the crew is made. */
  readonly stage: string;
  readonly replicas: number;
  /** The stages measured since the twin was last at this point. */
  readonly measured: readonly string[];
  /** A fill that began and has not finished: the twin is part way between two stages. */
  readonly pending?: string;
  /** Everything the bench made, merged across fills; absent before the crew. */
  readonly manifest?: Manifest;
}

/**
 * The stages named, smallest first: `1x` (the copy as restored), `<n>x`
 * (n times the census), and `<n>m` (the event log at n million events).
 * Two that come to the same size are one stage.
 */
export function stagesOf(shape: Shape, names: readonly string[]): Stage[] {
  const events = Math.max(1, totals(shape).events);
  const out = names.map((name): Stage => {
    const times = /^(\d+)x$/.exec(name);
    if (times) return { name, replicas: Math.max(0, Number(times[1]) - 1) };
    const million = /^(\d+)m$/.exec(name);
    if (million) return { name, replicas: Math.max(0, Math.ceil((Number(million[1]) * 1e6) / events) - 1) };
    throw new Error(`a stage is <n>x or <n>m, not ${name}`);
  });
  // Two names that come to the same size are one stage, named for both (10x-10m).
  const by = new Map<number, string[]>();
  for (const s of out) by.set(s.replicas, [...(by.get(s.replicas) ?? []), s.name]);
  return [...by].sort(([a], [b]) => a - b).map(([replicas, names]) => ({ name: names.join('-'), replicas }));
}

/** The crew: CREW people with the share of every count CREW of the census's people own. */
export function crewOf(shape: Shape): Shape {
  const f = Math.min(1, CREW / Math.max(1, shape.people));
  const part = (n: number): number => Math.round(n * f);
  const spaces = shape.spaces.map((s) => ({ items: part(s.items), events: part(s.events), documents: part(s.documents) })).filter((s) => s.items + s.documents > 0);
  return { ...shape, people: Math.min(CREW, shape.people), spaces, records: part(shape.records), comments: part(shape.comments), links: part(shape.links) };
}

/** What the twin holds next to production, as a multiple of production's events. */
export function multipleOf(state: BenchState): number {
  const base = Math.max(1, totals(state.shape).events);
  return Math.round(((base + (state.manifest?.counts.events ?? 0)) / base) * 100) / 100;
}

/** One fill folded into what the bench made before. */
export function merged(before: Manifest | undefined, built: Built, shape: Shape, replicas: number): Manifest {
  const { seconds: _seconds, ...kept } = built;
  if (!before) return { ...kept, scale: replicas, built: new Date().toISOString(), counted: shape.counted };
  const sum = (k: keyof Built['counts']): number => before.counts[k] + built.counts[k];
  return {
    lead: before.lead,
    people: [...before.people, ...built.people],
    workspaces: [...before.workspaces, ...built.workspaces],
    registries: [...before.registries, ...built.registries],
    programs: [...before.programs, ...built.programs],
    kinds: [...before.kinds, ...built.kinds],
    counts: { items: sum('items'), events: sum('events'), documents: sum('documents'), records: sum('records'), comments: sum('comments') },
    scale: replicas,
    built: new Date().toISOString(),
    counted: before.counted,
  };
}

/** What a job does next: make the crew, measure the stage the twin holds, fill to the next, or nothing. */
export function nextStep(state: BenchState, stages: readonly Stage[]): { act: 'crew' } | { act: 'measure'; stage: string } | { act: 'fill'; to: Stage } | { act: 'done' } {
  if (state.pending) throw new Error(`a fill to ${state.pending} stopped part way, so the twin is between two sizes: reset it to its last saved point (dev env reset <point>) and run again`);
  if (!state.manifest) return { act: 'crew' };
  if (state.stage && !state.measured.includes(state.stage)) return { act: 'measure', stage: state.stage };
  const to = stages.find((s) => s.replicas > state.replicas);
  return to ? { act: 'fill', to } : { act: 'done' };
}
