/**
 * Sprout's chat beside T3 Code's, feature by feature (VAN-5026, VAN-5042
 * point 20): which features it has, and what upstream changed in them since.
 * Pure: every fact about the upstream repository comes through `Upstream`,
 * so the comparison is tested without git.
 *
 * A file here names what it matches in a header line near its top, with the
 * upstream commit it matched:
 *
 *     // upstream: t3code composer.stash@<commit>
 *     // upstream: t3code apps/web/src/composer-logic.ts@<commit>
 *
 * The first claims a feature: this file builds it, and its behaviour matched
 * every evidence file of the feature at that commit. The second ports one
 * upstream file as it stands. A target with a slash is a path. One file may
 * carry several lines, and several files may share a target.
 */
import { Glob } from 'bun';
import type { Feature } from './features.ts';
import type { Registry, Scope } from './scope.ts';

export interface Pin {
  /** This repository's file, relative to its root. */
  readonly file: string;
  /** A feature's id, or an upstream path. */
  readonly target: string;
  readonly sha: string;
}

export interface Commit {
  readonly sha: string;
  readonly date: string;
  readonly subject: string;
  /** The files the commit touched, when the caller asked for them. */
  readonly files?: readonly string[];
}

export interface Upstream {
  readonly head: string;
  readonly headDate: string;
  /** Every file at the head. */
  readonly files: ReadonlySet<string>;
  /** Commits since `sha` that touched one path, newest first. */
  commitsSince(sha: string, path: string): readonly Commit[];
  /** Every commit since `sha` with the files it touched, newest first. */
  changesSince(sha: string): readonly Commit[];
  /** Where a file at `sha` lives at the head, when it was renamed. */
  renamedTo(sha: string, path: string): string | undefined;
  /** The file's text at the head. */
  read(path: string): string;
  /** The file's text at `sha`, when it was there. */
  readAt(sha: string, path: string): string | undefined;
}

/** One upstream file a file here ports as it stands. */
export type FileStatus =
  | { readonly kind: 'current'; readonly upstream: string; readonly ours: readonly Pin[] }
  | { readonly kind: 'behind'; readonly upstream: string; readonly ours: readonly Pin[]; readonly commits: readonly Commit[] }
  | { readonly kind: 'gone'; readonly upstream: string; readonly ours: readonly Pin[]; readonly renamedTo?: string };

/**
 * `have`: a file here claims the feature. `started`: files here port some of
 * its upstream files, and none claims it yet. `missing`: nothing here.
 */
export type FeatureState = 'have' | 'started' | 'missing' | 'skipped';

export interface FeatureStatus {
  readonly id: string;
  readonly area: string;
  readonly name: string;
  readonly state: FeatureState;
  /** Why it is skipped. */
  readonly reason?: string;
  /** Why it is kept, when only people who write code use it. */
  readonly coders?: string;
  /** The upstream files at the head that are its evidence. */
  readonly files: readonly string[];
  /** The pins that claim it or port one of its files. */
  readonly ours: readonly Pin[];
  /** The upstream commit its claim matched; the one furthest behind, when several files claim it. */
  readonly matched?: string;
  /** Upstream commits to its evidence since those pins, newest first: what to judge. */
  readonly changes: readonly Commit[];
}

export interface RegistryResult {
  readonly name: string;
  readonly upstream: string;
  /** The files that hold our names; none means the list is not built yet. */
  readonly portedIn: readonly string[];
  readonly missing: readonly string[];
  readonly extra: readonly string[];
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
}

export interface Stray {
  readonly pin: Pin;
  readonly why: string;
}

export interface Comparison {
  readonly head: string;
  readonly headDate: string;
  readonly features: readonly FeatureStatus[];
  /** Upstream files ported as they stand. */
  readonly ports: readonly FileStatus[];
  /** Upstream chat files no feature claims: the feature list is short of them. */
  readonly unclaimed: readonly string[];
  /** Features whose evidence matches no upstream file: the list names what is gone. */
  readonly empty: readonly string[];
  /** Pins that name nothing the feature list or the scope knows. */
  readonly strays: readonly Stray[];
  readonly registries: readonly RegistryResult[];
}

const HEADER = /^\s*(?:\/\/|\/?\*+)\s*upstream:\s*t3code\s+(\S+)@([0-9a-f]{7,40})\b/;
const HEADER_LINES = 40;

/** What a file of this repository names in its header lines. */
export function parsePins(file: string, text: string): Pin[] {
  const pins: Pin[] = [];
  for (const line of text.split('\n').slice(0, HEADER_LINES)) {
    const m = HEADER.exec(line);
    if (m?.[1] && m[2]) pins.push({ file, target: m[1], sha: m[2] });
  }
  return pins;
}

const isPath = (target: string) => target.includes('/');

function matcher(globs: readonly string[]): (path: string) => boolean {
  const compiled = globs.map((g) => new Glob(g));
  return (path) => compiled.some((g) => g.match(path));
}

/** Whether the scope takes a path, and the reason it skips one. */
export function placeOf(scope: Scope, path: string): { taken: boolean; skip?: string } {
  if (!matcher(scope.take)(path)) return { taken: false };
  const skip = scope.skip.find((s) => new Glob(s.glob).match(path));
  return skip ? { taken: true, skip: skip.reason } : { taken: true };
}

/** The scope's questions about a path, with every glob compiled once. */
function lens(scope: Scope) {
  const taken = matcher(scope.take);
  const skipped = matcher(scope.skip.map((s) => s.glob));
  const evidence = scope.features.map((f) => ({ feature: f, match: matcher(f.evidence) }));
  const inChat = (path: string) => taken(path) && !skipped(path);
  return { taken, inChat, evidence, featuresOf: (path: string) => evidence.filter((e) => e.match(path)).map((e) => e.feature) };
}

/** The pin with the most upstream commits since it: the one furthest behind. */
function furthest(pins: readonly Pin[], count: (pin: Pin) => number): Pin {
  let worst = pins[0] as Pin;
  let most = -1;
  for (const p of pins) {
    const n = count(p);
    if (n > most) {
      most = n;
      worst = p;
    }
  }
  return worst;
}

function fileStatus(up: Upstream, path: string, ours: readonly Pin[]): FileStatus {
  const pin = furthest(ours, (p) => up.commitsSince(p.sha, path).length);
  if (!up.files.has(path)) {
    const renamedTo = up.renamedTo(pin.sha, path);
    return renamedTo ? { kind: 'gone', upstream: path, ours, renamedTo } : { kind: 'gone', upstream: path, ours };
  }
  const commits = up.commitsSince(pin.sha, path);
  return commits.length ? { kind: 'behind', upstream: path, ours, commits } : { kind: 'current', upstream: path, ours };
}

/** Commits by sha, each with every file any source said it touched, newest first. */
function mergeCommits(lists: readonly (readonly Commit[])[]): Commit[] {
  const by = new Map<string, { commit: Commit; files: Set<string> }>();
  for (const list of lists) for (const c of list) {
    const at = by.get(c.sha) ?? { commit: c, files: new Set<string>() };
    for (const f of c.files ?? []) at.files.add(f);
    by.set(c.sha, at);
  }
  return [...by.values()].map(({ commit, files }) => ({ ...commit, files: [...files].sort() })).sort((a, b) => b.date.localeCompare(a.date));
}

function ids(pattern: RegExp, text: string): Set<string> {
  return new Set([...text.matchAll(pattern)].map((m) => m[1]).filter((v): v is string => Boolean(v)));
}

export function compareRegistry(registry: Registry, upstreamText: string, ported: readonly { file: string; text: string }[]): RegistryResult {
  const theirs = ids(registry.pattern, upstreamText);
  const ours = new Set(ported.flatMap((p) => [...ids(registry.ours?.pattern ?? registry.pattern, p.text)]));
  const skipped: { id: string; reason: string }[] = [];
  const missing: string[] = [];
  for (const id of [...theirs].sort()) {
    const skip = registry.skip.find((s) => s.match.test(id));
    if (skip) skipped.push({ id, reason: skip.reason });
    else if (!ours.has(id)) missing.push(id);
  }
  const extra = [...ours].filter((id) => !theirs.has(id)).sort();
  return { name: registry.name, upstream: registry.upstream, portedIn: ported.map((p) => p.file), missing, extra, skipped };
}

function featureStatus(up: Upstream, feature: Feature, files: readonly string[], claims: readonly Pin[], ported: ReadonlyMap<string, readonly Pin[]>, match: (path: string) => boolean, inChat: (path: string) => boolean): FeatureStatus {
  const base = { id: feature.id, area: feature.area, name: feature.name, files, ...(feature.coders ? { coders: feature.coders } : {}) };
  const portedHere = [...ported].filter(([path]) => match(path));
  const ours = [...claims, ...portedHere.flatMap(([, pins]) => pins)];
  if (feature.skip) return { ...base, state: 'skipped', reason: feature.skip, ours, changes: [] };
  // A ported file answers for itself, from its own pin; the claim answers for every other file.
  const lists: Commit[][] = portedHere.map(([path, pins]) => {
    const pin = furthest(pins, (p) => up.commitsSince(p.sha, path).length);
    return up.commitsSince(pin.sha, path).map((c) => ({ ...c, files: [path] }));
  });
  let matched: string | undefined;
  if (claims.length) {
    const touched = (c: Commit) => (c.files ?? []).filter((f) => match(f) && inChat(f) && !ported.has(f));
    matched = furthest(claims, (p) => up.changesSince(p.sha).filter((c) => touched(c).length).length).sha;
    lists.push(up.changesSince(matched).map((c) => ({ ...c, files: touched(c) })).filter((c) => c.files.length));
  }
  const state: FeatureState = claims.length ? 'have' : portedHere.length ? 'started' : 'missing';
  return { ...base, state, ours, ...(matched ? { matched } : {}), changes: mergeCommits(lists) };
}

/** The whole comparison: every feature, every ported file, what the list lacks, and each registry. */
export function compare(scope: Scope, up: Upstream, pins: readonly Pin[], readOurs: (file: string) => string): Comparison {
  const l = lens(scope);
  const known = new Map(scope.features.map((f) => [f.id, f]));
  const claims = new Map<string, Pin[]>();
  const ported = new Map<string, Pin[]>();
  const strays: Stray[] = [];
  for (const p of pins) {
    if (isPath(p.target)) {
      if (l.taken(p.target)) ported.set(p.target, [...(ported.get(p.target) ?? []), p]);
      else strays.push({ pin: p, why: 'the scope does not take this upstream path' });
      continue;
    }
    const feature = known.get(p.target);
    if (!feature) strays.push({ pin: p, why: 'the feature list has no feature with this id' });
    else if (feature.skip) strays.push({ pin: p, why: 'the feature list skips this feature' });
    else claims.set(p.target, [...(claims.get(p.target) ?? []), p]);
  }

  const chat = [...up.files].filter(l.inChat).sort();
  const unclaimed = chat.filter((path) => !l.featuresOf(path).length);
  const features = l.evidence.map(({ feature, match }) => featureStatus(up, feature, chat.filter(match), claims.get(feature.id) ?? [], ported, match, l.inChat));
  const registries = scope.registries.map((r) => {
    const files = r.ours?.files ?? (ported.get(r.upstream) ?? []).map((p) => p.file);
    const ours = files.map((file) => ({ file, text: readOurs(file) }));
    return compareRegistry(r, up.files.has(r.upstream) ? up.read(r.upstream) : '', ours);
  });
  return {
    head: up.head,
    headDate: up.headDate,
    features,
    ports: [...ported].sort(([a], [b]) => a.localeCompare(b)).map(([path, ours]) => fileStatus(up, path, ours)),
    unclaimed,
    empty: features.filter((f) => !f.files.length).map((f) => f.id),
    strays,
    registries,
  };
}

export interface Tally {
  readonly have: number;
  readonly started: number;
  readonly missing: number;
  readonly skipped: number;
  /** Features kept only for people who write code. */
  readonly coders: number;
  /** Features we have that upstream changed since we matched them. */
  readonly toJudge: number;
}

export function tally(features: readonly FeatureStatus[]): Tally {
  const n = (s: FeatureState) => features.filter((f) => f.state === s).length;
  const [have, started, missing, skipped] = [n('have'), n('started'), n('missing'), n('skipped')];
  const coders = features.filter((f) => f.state !== 'skipped' && f.coders).length;
  return { have, started, missing, skipped, coders, toJudge: features.filter((f) => f.state === 'have' && f.changes.length).length };
}

export interface Moved {
  /** The upstream head the last run saw. */
  readonly from: string;
  /** Commits since then that touched the chat, newest first, each with the features it touched. */
  readonly commits: readonly (Commit & { readonly features: readonly string[] })[];
  /** Upstream chat files added since then. */
  readonly added: readonly string[];
  /** Text a person reads that the chat did not show then. */
  readonly strings: readonly { readonly file: string; readonly text: string }[];
}

/** The text a file shows a person, as the scope's patterns find it. */
export function stringsOf(scope: Scope, text: string): Set<string> {
  const found = new Set<string>();
  for (const pattern of scope.strings) for (const m of text.matchAll(pattern)) {
    const s = (m[1] ?? '').replace(/\s+/g, ' ').trim();
    if (s) found.add(s);
  }
  return found;
}

/** What moved in the chat upstream since the head the last run saw. */
export function whatMoved(scope: Scope, up: Upstream, from: string): Moved {
  const l = lens(scope);
  const commits = up
    .changesSince(from)
    .map((c) => ({ ...c, files: (c.files ?? []).filter(l.inChat) }))
    .filter((c) => c.files.length)
    .map((c) => ({ ...c, features: [...new Set(c.files.flatMap((f) => l.featuresOf(f).map((x) => x.id)))] }));
  const added: string[] = [];
  const strings: { file: string; text: string }[] = [];
  for (const file of [...new Set(commits.flatMap((c) => c.files))].sort()) {
    if (!up.files.has(file)) continue;
    const before = up.readAt(from, file);
    if (before === undefined) added.push(file);
    const old = stringsOf(scope, before ?? '');
    for (const text of stringsOf(scope, up.read(file))) if (!old.has(text)) strings.push({ file, text });
  }
  return { from, commits, added, strings };
}
