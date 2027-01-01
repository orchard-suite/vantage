/**
 * What heads every page of a space (VAN-5017), as data the app draws: its
 * name and kind, the line under its title, its level and the reader's
 * access as pills, a locked space's lock line, a mirror's source and the
 * copies under it, and the owner's and program's scopes with their
 * profiles. The Overview and an empty space share it.
 */
import { workspaceLock, type AccessibleWorkspace, type WorkspaceKind } from '../authz.ts';
import { areaReaders, everyoneArea, personalArea, spaceArea, type AreaReaders } from '../areas/area.ts';
import type { Carried, MirrorView } from '../workspace-mirror.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { levelOf, whoSees } from '../scopes/level.ts';
import { fieldTitle } from '../scopes/profile.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { spaceName } from './library.ts';

/** A space a line links to. */
export interface SpaceLink {
  readonly slug: string;
  readonly name: string;
}

/** A pill under the title: the space's level, or what the reader may do there. */
export interface SpacePill {
  readonly word: string;
  readonly warn?: true;
  /** What it means, on hover. */
  readonly title?: string;
}

/** A scope the space belongs to, with its profile: the owner's, or the program's. */
export interface ScopeCard {
  readonly axis: 'owner' | 'program';
  readonly name: string;
  readonly above: readonly string[];
  readonly fields: readonly { readonly title: string; readonly value: string; readonly from?: string }[];
}

export interface SpaceHead {
  readonly slug: string;
  readonly name: string;
  readonly kind: WorkspaceKind;
  /** Who reads it, when it is an area. */
  readonly readers?: AreaReaders;
  /** The reader may edit it. */
  readonly author: boolean;
  /** A Platform admin opened a space nobody shared with them. */
  readonly visiting: boolean;
  /** The line under the title: "Program in Platform". */
  readonly where?: string;
  readonly pills: readonly SpacePill[];
  /** Why the space takes no change: a tracker's copy, or a read-only switch. */
  readonly lock?: { readonly kind: 'mirror'; readonly tracker: string; readonly project: string; readonly sister?: SpaceLink } | { readonly kind: 'read-only' };
  /** What it copies from a tracker. */
  readonly mirror?: { readonly tracker: string; readonly project: string; readonly live: boolean; readonly carried?: Carried };
  /** The native space a copy sits under. */
  readonly under?: SpaceLink;
  /** The copies that sit under it. */
  readonly copies: readonly (SpaceLink & { readonly from?: { readonly tracker: string; readonly project: string; readonly live: boolean; readonly carried?: Carried } })[];
  readonly scopes: readonly ScopeCard[];
  /** The space its restricted area belongs to (VAN-2025): its crumbs start there. */
  readonly home?: SpaceLink;
}

/** What a reader who may not edit a space may do there. */
function accessWord(ws: AccessibleWorkspace): string | undefined {
  if (ws.role === 'author') return undefined;
  const lock = workspaceLock(ws);
  return lock === 'mirror' ? 'Copy' : lock ? 'Read-only' : 'You can view';
}

/** The space's level as a pill with who sees it (VAN-2015), and the reader's access when they may not edit it. */
export function spacePills(ws: AccessibleWorkspace): SpacePill[] {
  const level = levelOf(ws.level);
  const work = ws.work_kind ? `. Its work goes in ${ws.work_kind}` : '';
  const access = accessWord(ws);
  return [{ word: level.charAt(0).toUpperCase() + level.slice(1), ...(level === 'restricted' ? { warn: true as const } : {}), title: `Who can see it: ${whoSees(ws, level)}${work}` }, ...(access ? [{ word: access }] : [])];
}

/** Where a scope sits; a space named for its own scope reads from the one above it, so it never says it is part of itself. */
function scopeCard(s: WorkspaceScope, axis: ScopeCard['axis'], space: string, shown?: string): ScopeCard {
  const lift = axis === 'owner' && s.name === space && s.above.length > 0;
  return { axis, name: lift ? s.above[0]!.name : s.name, above: (lift ? s.above.slice(1) : s.above).map((a) => a.name), fields: s.profile.filter((f) => !(f.field === 'description' && f.value === shown)).map((f) => ({ title: fieldTitle(f.field), value: f.value, ...(f.from ? { from: f.from } : {}) })) };
}

/** The line under a space's title: where it sits, or who reads an area. */
function whereOf(ws: AccessibleWorkspace, scope: WorkspaceScope | undefined, program: WorkspaceScope | undefined): string {
  if (personalArea(ws)) return 'Shared with you and your own agents. Nothing in it leaves the hub.';
  if (everyoneArea(ws)) return 'The whole organization reads this. The authors of its space write it.';
  if (ws.kind === 'area') return 'Shared with the people this area clears. Nothing in it leaves the hub.';
  if (program) return `Program in ${scope?.name ?? program.above[program.above.length - 1]?.name ?? 'the estate'}`;
  if (scope) return `${ws.kind === 'personal' ? 'Personal space' : 'Space'} in ${scope.name}`;
  return ws.kind === 'personal' ? 'Your own space' : '';
}

export function spaceHead(o: { readonly ws: AccessibleWorkspace; readonly userId: string; readonly visiting: boolean; readonly source: MirrorView; readonly scope?: WorkspaceScope; readonly program?: WorkspaceScope; readonly workspaces: readonly AccessibleWorkspace[] }): SpaceHead {
  const { ws, source: v } = o;
  const lock = workspaceLock(ws);
  const where = whereOf(ws, o.scope, o.program);
  const home = ws.kind === 'area' ? o.workspaces.find((w) => w.id === ws.area_of) : undefined;
  const readers = areaReaders(ws);
  // Under its space an area goes by its own name; a reader who does not see the space needs the space's name with it.
  const name = home && spaceArea(ws) && ws.area_name ? ws.area_name : spaceName(ws, o.userId);
  return {
    slug: ws.slug,
    name,
    kind: ws.kind,
    ...(readers ? { readers } : {}),
    author: ws.role === 'author',
    visiting: o.visiting,
    ...(where ? { where } : {}),
    pills: spacePills(ws),
    ...(lock === 'mirror' && v.mirror ? { lock: { kind: 'mirror' as const, tracker: trackerName(v.mirror.tracker), project: v.mirror.project, ...(v.sister ? { sister: v.sister } : {}) } } : lock ? { lock: { kind: 'read-only' as const } } : {}),
    ...(v.mirror ? { mirror: { tracker: trackerName(v.mirror.tracker), project: v.mirror.project, live: v.mirror.live, ...(v.mirror.carried ? { carried: v.mirror.carried } : {}) } } : {}),
    ...(v.sister ? { under: v.sister } : {}),
    copies: v.mirrors.map((x) => ({ slug: x.slug, name: x.name, ...(x.tracker && x.project ? { from: { tracker: trackerName(x.tracker), project: x.project, live: x.live, ...(x.carried ? { carried: x.carried } : {}) } } : {}) })),
    scopes: [...(o.scope ? [scopeCard(o.scope, 'owner', name)] : []), ...(o.program ? [scopeCard(o.program, 'program', name)] : [])],
    ...(home ? { home: { slug: home.slug, name: spaceName(home, o.userId) } } : {}),
  };
}
