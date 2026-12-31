/**
 * How much of an estate is documented, fresh, and owned (VAN-0004), worked
 * out by a run of the detectors and kept for each space, so a page only
 * reads it. The parts of a space are the boxes of its systems' diagrams
 * and the repositories its connectors read or its documents are about. A
 * box is documented once a page names it, a repository once a page is
 * about it; either is fresh while one of those pages is; each has an owner
 * a person named, else who keeps its diagram, else who answers for the
 * area its space serves. The area is a thing too, though no part: it can
 * lack a page, evidence, and a second person who knows its code.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { displayNames } from '../auth/people.ts';
import { inService } from '../in-service.ts';
import { OWN_SPACE, OWNER, STALE_NOW, type PageContext } from '../pages/kept.ts';
import { stewardsOf } from '../tracking/owner.ts';
import type { Owner } from '../tracking/state.ts';
import type { BoxFacts } from './facts.ts';
import { isMachine, type BoxAuthors } from './keep.ts';

/** How many commits must be seen before one author is news: a new thing has one author, and that is no risk yet. */
export const BOX_COMMITS = 5;
export const REPOSITORY_COMMITS = 20;

/** What a thing lacks: a page about it, evidence in code, and more than one person who changed it (`one` names who). */
export interface Lacks {
  readonly page?: true;
  readonly evidence?: true;
  readonly one?: string;
}

/** A thing of a space, with what it lacks; a diagram's boxes that lack nothing are only counted. */
export type Thing =
  | { readonly kind: 'diagram'; readonly key: string; readonly name: string; readonly address: string; readonly owner: Owner | null; readonly boxes: number; readonly repository?: string; readonly gaps: readonly (Lacks & { readonly id: string; readonly name: string })[] }
  | ({ readonly kind: 'repository'; readonly key: string; readonly name: string; readonly owner: Owner | null; readonly commits: number } & Lacks)
  | ({ readonly kind: 'area'; readonly key: string; readonly name: string; readonly owner: Owner | null } & Lacks);

export interface Coverage {
  readonly parts: number;
  readonly documented: number;
  readonly fresh: number;
  readonly owned: number;
  readonly things: readonly Thing[];
}

/** A thing a space's page names among those that lack the most: a diagram by its document, a repository by its name. */
export interface Missing {
  readonly name: string;
  /** Its document, `<space>/<document>`; absent for a repository. */
  readonly address?: string;
  readonly says: string;
}

/** What a space's page shows of its coverage. */
export interface CoverageShown extends Pick<Coverage, 'parts' | 'documented' | 'fresh' | 'owned'> {
  readonly missing: readonly Missing[];
}

/** How many things a space's page names. */
const MISSING_SHOWN = 4;

/** The things that lack a page or an owner, the most boxes first. */
export function missingOf(things: readonly Thing[]): Missing[] {
  const rows = things.flatMap((t): (Missing & { n: number })[] => {
    if (t.kind === 'area') return [];
    const pages = t.kind === 'diagram' ? t.gaps.filter((g) => g.page).length : t.page ? 1 : 0;
    const says = [...(pages ? [t.kind === 'diagram' ? `${pages} of ${t.boxes} without a page` : 'no page'] : []), ...(t.owner ? [] : ['no owner'])];
    return says.length ? [{ name: t.name, ...(t.kind === 'diagram' ? { address: t.address } : {}), says: says.join(', '), n: pages }] : [];
  });
  return rows.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, MISSING_SHOWN).map(({ n: _, ...m }) => m);
}

interface SpaceRow {
  readonly id: string;
  readonly slug: string;
  readonly scope: string | null;
  readonly apart: boolean;
  readonly paged: boolean;
}

interface DocRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly workspace_id: string;
  readonly repository: string | null;
  readonly paged: boolean;
  readonly boxes: readonly BoxFacts[];
  readonly authors: Readonly<Record<string, BoxAuthors>>;
  readonly keeper: string | null;
  readonly fresh: boolean;
}

interface AuthorRow {
  readonly repository: string;
  readonly email: string;
  readonly name: string | null;
  readonly commits: number;
  readonly last_at: Date;
  readonly workspace_id: string;
}

/** A space whose things count (`w` workspaces): a team's, in service, that its people write here. */
const COUNTED = `${inService('w.id')} and not ${OWN_SPACE} and not w.read_only and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)`;

/** The last part of a repository's name, as people say it. */
export const shortName = (repository: string): string => repository.split('/').slice(-2).join('/');

/** Works every space's coverage out from what is kept now. */
async function workOut(db: Db, orgId: string): Promise<Map<string, Coverage>> {
  const [spaces, docs, elsewhere, authors, addresses, names, owners, scopes, stewards] = await Promise.all([
    db.query<SpaceRow>(
      `select w.id, w.slug, w.scope, w.level is not distinct from 'restricted' as apart,
              exists (select 1 from page_keep k join documents d on d.id = k.document_id where d.workspace_id = w.id and not d.archived) as paged
         from workspaces w where w.org_id = $1 and ${COUNTED} order by w.slug`,
      [orgId],
    ),
    db.query<DocRow>(
      `select d.id, d.slug, d.name, d.workspace_id, t.repository, t.paged, t.boxes, t.authors, ${OWNER} as keeper, k.document_id is not null and not ${STALE_NOW} as fresh
         from document_things t join documents d on d.id = t.document_id join workspaces w on w.id = d.workspace_id left join page_keep k on k.document_id = d.id
        where t.org_id = $1 and (t.repository is not null or t.boxes <> '[]'::jsonb) and not d.archived and not d.for_agents and ${COUNTED} order by d.slug, d.id`,
      [orgId],
    ),
    // A page in another document that names a box: one kept in a restricted area counts for that area alone.
    db.query<{ target_id: string; box: string; fresh: boolean }>(
      `select l.target_id, l.target_ref as box, bool_or(k.document_id is not null and not ${STALE_NOW}) as fresh
         from links l join documents s on s.id = l.source_id join workspaces w on w.id = s.workspace_id join documents d on d.id = l.target_id left join page_keep k on k.document_id = s.id
        where l.org_id = $1 and l.rel = 'box' and l.source_kind = 'document' and not s.archived and ${inService('w.id')} and (w.level is distinct from 'restricted' or w.id = d.workspace_id)
        group by l.target_id, l.target_ref`,
      [orgId],
    ),
    db.query<AuthorRow>('select repository, email, name, commits, last_at, workspace_id from repository_authors where org_id = $1 order by repository, email', [orgId]),
    db.query<{ address: string; user_id: string }>('select address, user_id from person_addresses where org_id = $1', [orgId]),
    displayNames(db, orgId),
    db.query<{ kind: string; key: string; owner_id: string }>('select o.kind, o.key, o.owner_id from thing_owners o join users u on u.id = o.owner_id and u.disabled_at is null where o.org_id = $1', [orgId]),
    db.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [orgId]),
    stewardsOf(db, orgId),
  ]);
  const personOf = new Map(addresses.map((a) => [a.address, a.user_id]));
  const calledBy = new Map(authors.map((a) => [a.email, a.name ?? a.email]));
  /** Each person behind some addresses, once, by the name people know them by. */
  const people = (emails: readonly string[]): Map<string, string> =>
    new Map(emails.filter((e) => !isMachine(e)).map((e) => [personOf.get(e) ?? e, names.get(personOf.get(e) ?? '') ?? calledBy.get(e) ?? e]));
  // Where one person writes all the code there is nobody to hand a thing to, so it is no news of any one thing.
  const shared = people(authors.map((a) => a.email)).size > 1;
  const one = (emails: readonly string[], commits: number, least: number): Pick<Lacks, 'one'> => {
    const who = shared && commits >= least ? [...people(emails).values()] : [];
    return who.length === 1 ? { one: who[0]! } : {};
  };
  const named = new Map(owners.map((o) => [`${o.kind} ${o.key}`, o.owner_id]));
  const user = (id: string | null | undefined): Owner | null => (id ? { kind: 'user', id } : null);
  const away = new Map(elsewhere.map((l) => [`${l.target_id} ${l.box}`, l.fresh]));
  const scopeName = new Map(scopes.map((s) => [s.id, s.name]));
  const spaceById = new Map(spaces.map((s) => [s.id, s]));

  // A repository belongs to one space: where a connector read it last, else the first whose document is about it.
  const byRepository = new Map<string, { home?: string; at: number; authors: AuthorRow[]; docs: DocRow[] }>();
  const at = (repository: string) => byRepository.get(repository) ?? byRepository.set(repository, { at: 0, authors: [], docs: [] }).get(repository)!;
  for (const a of authors) {
    const r = at(a.repository);
    r.authors.push(a);
    if (spaceById.has(a.workspace_id) && a.last_at.getTime() >= r.at) Object.assign(r, { home: a.workspace_id, at: a.last_at.getTime() });
  }
  for (const d of docs) if (d.repository) {
    const r = at(d.repository);
    r.docs.push(d);
    r.home ??= d.workspace_id;
  }

  const out = new Map<string, Coverage>();
  for (const s of spaces) {
    const steward = s.scope ? stewards.get(s.scope) ?? null : null;
    const things: Thing[] = [];
    const sum = { parts: 0, documented: 0, fresh: 0, owned: 0 };
    const count = (documented: boolean, fresh: boolean, owned: boolean): void => {
      sum.parts++;
      if (documented) sum.documented++;
      if (documented && fresh) sum.fresh++;
      if (owned) sum.owned++;
    };
    for (const d of docs) {
      if (d.workspace_id !== s.id || !d.boxes.length) continue;
      const owner = user(d.paged ? d.keeper : named.get(`diagram ${d.id}`) ?? d.keeper) ?? steward;
      const gaps = d.boxes.flatMap((b) => {
        const other = away.get(`${d.id} ${b.id}`);
        const evidence = b.bound || b.files.length > 0;
        count(b.paged || other !== undefined, (b.paged && d.fresh) || other === true, owner !== null);
        const by = d.authors[b.id];
        const lacks: Lacks = { ...(b.paged || other !== undefined ? {} : { page: true as const }), ...(evidence ? {} : { evidence: true as const }), ...(by ? one(by.emails, by.commits, BOX_COMMITS) : {}) };
        return Object.keys(lacks).length ? [{ id: b.id, name: b.name, ...lacks }] : [];
      });
      things.push({ kind: 'diagram', key: d.id, name: d.name, address: `${s.slug}/${d.slug}`, owner, boxes: d.boxes.length, ...(d.repository ? { repository: d.repository } : {}), gaps });
    }
    const mine = [...byRepository].filter(([, r]) => r.home === s.id);
    for (const [repository, r] of mine) {
      const about = r.docs.filter((d) => d.paged && (d.workspace_id === s.id || !spaceById.get(d.workspace_id)?.apart));
      const owner = user(named.get(`repository ${repository}`)) ?? steward;
      const commits = r.authors.reduce((n, a) => n + (isMachine(a.email) ? 0 : a.commits), 0);
      count(about.length > 0, about.some((d) => d.fresh), owner !== null);
      things.push({ kind: 'repository', key: repository, name: shortName(repository), owner, commits, ...(about.length ? {} : { page: true as const }), ...one(r.authors.map((a) => a.email), commits, REPOSITORY_COMMITS) });
    }
    // One area can have many spaces: it is told of once, in the first of them.
    const together = s.scope ? spaces.filter((x) => x.scope === s.scope && !x.apart) : [];
    if (s.scope && together[0]?.id === s.id) {
      const code = [...byRepository.values()].filter((r) => together.some((x) => x.id === r.home));
      const all = code.flatMap((r) => r.authors);
      things.push({
        kind: 'area',
        key: s.scope,
        name: scopeName.get(s.scope) ?? s.scope,
        owner: steward,
        ...(together.some((x) => x.paged) ? {} : { page: true as const }),
        ...(code.length && !docs.some((d) => together.some((x) => x.id === d.workspace_id) && d.boxes.some((b) => b.bound || b.files.length)) ? { evidence: true as const } : {}),
        // One repository says it of itself.
        ...(code.length > 1 ? one(all.map((a) => a.email), all.reduce((n, a) => n + (isMachine(a.email) ? 0 : a.commits), 0), REPOSITORY_COMMITS) : {}),
      });
    }
    if (things.length) out.set(s.id, { ...sum, things });
  }
  return out;
}

/** Works every space's coverage out again and keeps what changed. */
export async function measureEstate(ctx: PageContext, orgId: string): Promise<void> {
  const now = await workOut(ctx.db, orgId);
  const rows = [...now].map(([id, c]) => ({ id, parts: c.parts, documented: c.documented, fresh: c.fresh, owned: c.owned, things: c.things, missing: missingOf(c.things) }));
  await ctx.db.query('delete from space_coverage where org_id = $1 and not (workspace_id = any($2::text[]))', [orgId, rows.map((r) => r.id)]);
  if (!rows.length) return;
  await ctx.db.query(
    `insert into space_coverage (workspace_id, org_id, parts, documented, fresh, owned, things, missing)
       select x.id, $1, x.parts, x.documented, x.fresh, x.owned, x.things, x.missing from jsonb_to_recordset($2::jsonb) as x(id text, parts int, documented int, fresh int, owned int, things jsonb, missing jsonb)
     on conflict (workspace_id) do update set parts = excluded.parts, documented = excluded.documented, fresh = excluded.fresh, owned = excluded.owned, things = excluded.things, missing = excluded.missing, worked_at = now()
       where (space_coverage.parts, space_coverage.documented, space_coverage.fresh, space_coverage.owned, space_coverage.things, space_coverage.missing) is distinct from (excluded.parts, excluded.documented, excluded.fresh, excluded.owned, excluded.things, excluded.missing)`,
    [orgId, JSON.stringify(rows)],
  );
}

/** A space's coverage as last worked out; undefined for one that holds nothing of an estate. */
export const coverageOf = (db: Db, workspaceId: string): Promise<Coverage | undefined> => maybe<Coverage>(db, 'select parts, documented, fresh, owned, things from space_coverage where workspace_id = $1', [workspaceId]);
