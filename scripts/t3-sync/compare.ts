/**
 * How far the clone of T3 Code's chat is from upstream (VAN-5026). Pure:
 * every fact about the upstream repository comes through `Upstream`, so the
 * comparison is tested without git.
 *
 * A ported file names its source in a header line near its top:
 *
 *     // upstream: t3code apps/web/src/components/chat/WorkLog.tsx@<commit>
 *
 * One file may name several sources, and several files may share one.
 */
import { Glob } from 'bun';
import type { Registry, Scope } from './scope.ts';

export interface Port {
  /** This repository's file, relative to its root. */
  readonly file: string;
  readonly upstream: string;
  readonly sha: string;
}

export interface Commit {
  readonly sha: string;
  readonly date: string;
  readonly subject: string;
  /** In-scope files the commit touched, when the caller asked for them. */
  readonly files?: readonly string[];
}

export interface Upstream {
  readonly head: string;
  readonly headDate: string;
  /** Every file at the head. */
  readonly files: ReadonlySet<string>;
  commitsSince(sha: string, path: string): readonly Commit[];
  existedAt(sha: string, path: string): boolean;
  /** Where a file at `sha` lives at the head, when it was renamed. */
  renamedTo(sha: string, path: string): string | undefined;
  /** The file's text at the head. */
  read(path: string): string;
}

export type FileStatus =
  | { readonly kind: 'current'; readonly upstream: string; readonly ours: readonly Port[] }
  | { readonly kind: 'behind'; readonly upstream: string; readonly ours: readonly Port[]; readonly commits: readonly Commit[] }
  | { readonly kind: 'gone'; readonly upstream: string; readonly ours: readonly Port[]; readonly renamedTo?: string }
  | { readonly kind: 'todo'; readonly upstream: string; readonly added: boolean }
  | { readonly kind: 'skipped'; readonly upstream: string; readonly reason: string };

export interface RegistryResult {
  readonly name: string;
  readonly upstream: string;
  /** The files that port the registry; none means nothing is ported yet. */
  readonly portedIn: readonly string[];
  readonly missing: readonly string[];
  readonly extra: readonly string[];
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
}

export interface Comparison {
  readonly head: string;
  readonly headDate: string;
  readonly files: readonly FileStatus[];
  /** Ported files that name an upstream path the scope does not take. */
  readonly strays: readonly Port[];
  readonly registries: readonly RegistryResult[];
}

const HEADER = /^\s*(?:\/\/|\/?\*+)\s*upstream:\s*t3code\s+(\S+)@([0-9a-f]{7,40})\b/;
const HEADER_LINES = 40;

/** The sources a file of this repository names in its header lines. */
export function parsePorts(file: string, text: string): Port[] {
  const ports: Port[] = [];
  for (const line of text.split('\n').slice(0, HEADER_LINES)) {
    const m = HEADER.exec(line);
    if (m?.[1] && m[2]) ports.push({ file, upstream: m[1], sha: m[2] });
  }
  return ports;
}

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

function oldest(up: Upstream, ports: readonly Port[], path: string): Port {
  // The pin with the most upstream commits since it is the one furthest behind.
  let worst = ports[0] as Port;
  let most = -1;
  for (const p of ports) {
    const n = up.commitsSince(p.sha, path).length;
    if (n > most) {
      most = n;
      worst = p;
    }
  }
  return worst;
}

function statusOf(up: Upstream, path: string, ours: readonly Port[]): FileStatus {
  const pin = oldest(up, ours, path);
  if (!up.files.has(path)) {
    const renamedTo = up.renamedTo(pin.sha, path);
    return renamedTo ? { kind: 'gone', upstream: path, ours, renamedTo } : { kind: 'gone', upstream: path, ours };
  }
  const commits = up.commitsSince(pin.sha, path);
  return commits.length ? { kind: 'behind', upstream: path, ours, commits } : { kind: 'current', upstream: path, ours };
}

function ids(registry: Registry, text: string): Set<string> {
  return new Set([...text.matchAll(registry.pattern)].map((m) => m[1]).filter((v): v is string => Boolean(v)));
}

export function compareRegistry(registry: Registry, upstreamText: string, ported: readonly { file: string; text: string }[]): RegistryResult {
  const theirs = ids(registry, upstreamText);
  const ours = new Set(ported.flatMap((p) => [...ids(registry, p.text)]));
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

/** The whole comparison: every in-scope upstream file, the strays, and each registry. */
export function compare(scope: Scope, up: Upstream, ports: readonly Port[], readOurs: (file: string) => string): Comparison {
  const byUpstream = new Map<string, Port[]>();
  const strays: Port[] = [];
  for (const p of ports) {
    if (!placeOf(scope, p.upstream).taken) {
      strays.push(p);
      continue;
    }
    byUpstream.set(p.upstream, [...(byUpstream.get(p.upstream) ?? []), p]);
  }
  const base = ports.map((p) => p.sha);
  const files: FileStatus[] = [];
  const seen = new Set<string>();
  for (const path of [...up.files].sort()) {
    const place = placeOf(scope, path);
    if (!place.taken) continue;
    seen.add(path);
    const ours = byUpstream.get(path);
    if (ours) files.push(statusOf(up, path, ours));
    else if (place.skip) files.push({ kind: 'skipped', upstream: path, reason: place.skip });
    else files.push({ kind: 'todo', upstream: path, added: base.length > 0 && base.every((sha) => !up.existedAt(sha, path)) });
  }
  for (const [path, ours] of byUpstream) if (!seen.has(path)) files.push(statusOf(up, path, ours));

  const registries = scope.registries.map((r) => {
    const ported = (byUpstream.get(r.upstream) ?? []).map((p) => ({ file: p.file, text: readOurs(p.file) }));
    return compareRegistry(r, up.files.has(r.upstream) ? up.read(r.upstream) : '', ported);
  });
  return { head: up.head, headDate: up.headDate, files, strays, registries };
}

export interface Tally {
  readonly current: number;
  readonly behind: number;
  readonly gone: number;
  readonly todo: number;
  readonly skipped: number;
  /** Current files over every file the clone owes: current, behind, gone, and to port. */
  readonly parity: number;
}

export function tally(files: readonly FileStatus[]): Tally {
  const n = (k: FileStatus['kind']) => files.filter((f) => f.kind === k).length;
  const [current, behind, gone, todo, skipped] = [n('current'), n('behind'), n('gone'), n('todo'), n('skipped')];
  const owed = current + behind + gone + todo;
  return { current, behind, gone, todo, skipped, parity: owed ? current / owed : 0 };
}
