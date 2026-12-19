/**
 * The standards library every signed-in person reads (VAN-3093): every
 * scope with the lines that bind it, and for one scope each line, why it
 * binds there (its own, inherited, or by a domain), and every scope it
 * reaches. It reads through the one check every door calls: domain lines
 * and the estate's own to everyone, house lines and exception detail to
 * the scope's members, org readers, and admins.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { ESTATE, scopeKey, scopeName, type DomainPin, type ScopeKey, type StandardLine } from './model.ts';
import { latestEditions } from './repo.ts';
import { editionWithheld, readableEdition, readsLine, standardReader } from './access.ts';
import { pathText } from './text.ts';
import { standardNow } from '../scopes/now.ts';

export interface LibraryScope {
  readonly key: string;
  readonly name: string;
  readonly kind: string;
  readonly depth: number;
  readonly home?: string;
  /** The lines the reader reads there, and whether some are withheld. */
  readonly lines: number;
  readonly withheld: boolean;
}

/** Every scope, the whole estate first, parents before children. */
export async function libraryIndex(ctx: AppContext, p: Principal): Promise<LibraryScope[]> {
  const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const [{ published }, r] = await Promise.all([latestEditions(ctx.dbRead, p.orgId), standardReader(ctx.dbRead, p)]);
  const depth = new Map<string, number>([['', 0]]);
  return [{ id: '', name: 'The whole estate', kind: ESTATE, parent: undefined as string | undefined, home: undefined as string | undefined }, ...tree].map((s) => {
    const d = s.id === '' ? 0 : (depth.get(s.parent ?? '') ?? 0) + 1;
    depth.set(s.id, d);
    const e = published.get(s.id);
    return { key: scopeName(s.id), name: s.name, kind: s.kind, depth: d, ...(s.home !== undefined ? { home: s.home } : {}), lines: e ? readableEdition(r, e).body.lines.length : 0, withheld: e ? editionWithheld(r, e) : false };
  });
}

export interface LibraryLine {
  readonly ref: string;
  readonly title: string;
  readonly line: string;
  readonly binding: string;
  readonly binds: readonly string[];
  /** own, inherited, or domain, and the words for how it came. */
  readonly why: 'own' | 'inherited' | 'domain';
  readonly how: string;
  readonly topic?: string;
  /** Every scope its line reaches, by name as an address says it. */
  readonly reaches: readonly string[];
  /** Exceptions in force on it here. */
  readonly exceptions: number;
}

export interface LibraryPage {
  readonly scope: LibraryScope;
  readonly edition?: number;
  readonly domains: readonly DomainPin[];
  readonly lines: readonly LibraryLine[];
  readonly withheld: boolean;
}

const whyOf = (l: StandardLine): LibraryLine['why'] => (l.topic !== undefined ? 'domain' : l.path.length ? 'inherited' : 'own');

export async function libraryPage(ctx: AppContext, p: Principal, asked: string): Promise<LibraryPage> {
  const name = await standardNow(ctx.dbRead, p.orgId, asked);
  const index = await libraryIndex(ctx, p);
  const scope = index.find((s) => s.key === name);
  if (!scope) throw new HttpError(404, `no scope ${name}; the library lists every scope`);
  const [{ published }, r] = await Promise.all([latestEditions(ctx.dbRead, p.orgId), standardReader(ctx.dbRead, p)]);
  const key = scopeKey(name);
  const whole = published.get(key);
  if (!whole) return { scope, domains: [], lines: [], withheld: false };
  const e = readableEdition(r, whole);
  // Where each line reaches: every scope whose edition carries it and lets this reader read it there.
  const reaches = new Map<string, string[]>();
  for (const [at, ed] of published) for (const l of ed.body.lines) if (readsLine(r, at, l)) reaches.set(l.record, [...(reaches.get(l.record) ?? []), scopeName(at as ScopeKey)]);
  const lines = e.body.lines.map((l): LibraryLine => ({
    ref: l.ref,
    title: l.title,
    line: l.position.line,
    binding: l.position.binding,
    binds: l.position.binds,
    why: whyOf(l),
    how: pathText(l),
    ...(l.topic !== undefined ? { topic: l.topic } : {}),
    reaches: (reaches.get(l.record) ?? []).sort(),
    exceptions: e.body.exceptions.filter((x) => x.line_record === l.record).length,
  }));
  return { scope, edition: whole.version, domains: e.body.domains ?? [], lines, withheld: editionWithheld(r, whole) };
}
