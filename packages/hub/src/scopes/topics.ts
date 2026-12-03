/**
 * Topics a scope hands out (VAN-3075). A scope's entry in the tree names
 * the topics it delegates, each to an owner scope (every workspace that
 * scope or one below it owns holds it) or to one workspace, with the
 * steward who rules for the topic. A line whose workspace holds its topic
 * at a scope belongs to that scope: it reaches from there, and its
 * exceptions, conflicts, and checks follow it. Pure: callers load the tree.
 */
import { z } from 'zod';
import type { Scope } from './repo.ts';

/** A topic's name, in the estate's own words: platform, security, data. */
export const TopicName = z.string().trim().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a topic is lower case: letters, digits, dash, at most 40 characters, such as platform');

export const TopicGrantSchema = z
  .object({
    owner: z.string().min(1).optional().describe('The scope that holds it, with every scope below; or name one workspace'),
    workspace: z.string().min(1).optional().describe('The one workspace that holds it'),
    steward: z.string().min(1).optional().describe("Who rules for the topic; the delegating scope's steward when none"),
    name: z.string().trim().min(1).max(40).optional().describe('How a person reads the topic, such as AI; the topic with a capital first letter when none'),
    applies: z.string().trim().min(1).max(200).optional().describe('One sentence that says when a reader is in the domain, such as "when you build on or change the cloud platform" (VAN-3092)'),
  })
  .strict()
  .refine((g) => (g.owner === undefined) !== (g.workspace === undefined), 'a topic is handed to an owner: <scope> or a workspace: <slug>, one of the two');

export type TopicGrant = z.output<typeof TopicGrantSchema>;

export const TopicsSchema = z.record(TopicName, TopicGrantSchema).default({});

/** A scope a workspace holds a topic at: the scope the line reaches from, and who rules for the topic there. */
export interface TopicHome {
  readonly scope: string;
  readonly topic: string;
  /** The topic's steward, else the delegating scope's. */
  readonly steward?: string;
}

/** A workspace as a topic grant sees it: its slug, and its owner scope, or null for the whole estate. */
export interface Holder {
  readonly slug: string;
  readonly scope: string | null;
}

/** A scope and those above it, nearest first. */
function chain(id: string | null, byId: ReadonlyMap<string, Scope>): string[] {
  const out: string[] = [];
  for (let at = id === null ? undefined : byId.get(id); at && !out.includes(at.id); at = at.parent !== undefined ? byId.get(at.parent) : undefined) out.push(at.id);
  return out;
}

/** Whether the workspace holds this grant: it is the workspace named, or its scope is the owner or below it. */
export function holds(grant: TopicGrant, w: Holder, byId: ReadonlyMap<string, Scope>): boolean {
  if (grant.workspace !== undefined) return grant.workspace === w.slug;
  return chain(w.scope, byId).includes(grant.owner!);
}

const home = (s: Scope, topic: string, g: TopicGrant): TopicHome => ({ scope: s.id, topic, ...((g.steward ?? s.steward) !== undefined ? { steward: g.steward ?? s.steward } : {}) });

/** Every topic the workspace holds, and where, in tree order. */
export function heldBy(w: Holder, tree: readonly Scope[]): TopicHome[] {
  const byId = new Map(tree.map((s) => [s.id, s]));
  return tree.flatMap((s) => Object.entries(s.topics).flatMap(([topic, g]) => (holds(g, w, byId) ? [home(s, topic, g)] : [])));
}

/** The scopes the workspace holds `topic` at. */
export function topicHomes(topic: string, w: Holder, tree: readonly Scope[]): TopicHome[] {
  return heldBy(w, tree).filter((h) => h.topic === topic);
}

/** Every grant of `topic` in the tree, as `<scope> to <holder>`, for an answer that refuses one. */
export function grantsOf(topic: string, tree: readonly Scope[]): string[] {
  return tree.flatMap((s) => {
    const g = s.topics[topic];
    return g ? [`${s.id} hands it to ${g.owner !== undefined ? `scope ${g.owner}` : `workspace ${g.workspace}`}`] : [];
  });
}

/**
 * Where a workspace's line reaches from: each scope that hands it the
 * line's topic, and its own scope too when that sits outside every such
 * scope's subtree. A line with no topic, or one not held, stays at its own.
 */
export function lineHomes(topic: string | undefined, w: Holder, tree: readonly Scope[]): { homes: TopicHome[]; own: boolean } {
  if (topic === undefined) return { homes: [], own: true };
  const homes = topicHomes(topic, w, tree);
  if (!homes.length) return { homes, own: true };
  const up = chain(w.scope, new Map(tree.map((s) => [s.id, s])));
  return { homes, own: !homes.some((h) => up.includes(h.scope)) };
}

/** A scope's topics as one line of an outline: `platform to scope pe (steward x)`. */
export function topicsLine(s: Pick<Scope, 'topics' | 'steward'>): string {
  return Object.entries(s.topics)
    .map(([topic, g]) => `${topic} to ${g.owner !== undefined ? `scope ${g.owner}` : `workspace ${g.workspace}`}${(g.steward ?? s.steward) !== undefined ? ` (steward ${g.steward ?? s.steward})` : ''}`)
    .join(', ');
}
