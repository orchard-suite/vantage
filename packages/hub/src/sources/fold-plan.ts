/**
 * What a cutover does, before it does it (VAN-3209): the mirror's owner
 * reads every item with the key it takes, every type with where it goes,
 * and what does not move. Nothing is written. The move itself
 * (`mirror-fold.ts`) works out the same types and the same merges, so the
 * plan and the move never say two things.
 */
import { maybe, type Db } from '../db/db.ts';
import { mayGo } from '../areas/area.ts';
import type { WorkspaceRow } from '../authz.ts';
import { DASHBOARDS, OVERVIEW } from '../dashboards/model.ts';
import { boardViewsAt } from '../prefs/board-views.ts';
import { codeOf, seriesChoice } from '../tracking/codes.ts';
import { jobOf, kindSlug, type KindRow } from '../tracking/kinds.ts';
import { mergeOf, type Merge } from './fold-merge.ts';
import type { MirrorRow } from './mirror.ts';

/** One thing and its address or key, before and after. */
export interface FoldMove {
  readonly from: string;
  readonly to: string;
}

export interface FoldPlan {
  readonly mirror: string;
  readonly into: { readonly slug: string; readonly name: string };
  /** The code the items' keys carry from then on. */
  readonly code: string;
  /** Every item with the key it takes, in the order it was made. Work filed in the team's space first moves the numbers on. */
  readonly items: readonly FoldMove[];
  /** Every document, each type's among them. */
  readonly documents: readonly FoldMove[];
  readonly types: readonly FoldMove[];
  /** The types that join one the team's space has. */
  readonly merges: readonly { readonly from: string; readonly into: string; readonly items: number; readonly states: Merge['states']; readonly gains: readonly string[]; readonly renamed: readonly FoldMove[]; readonly rules: readonly string[] }[];
  readonly dashboards: readonly FoldMove[];
  readonly boards: number;
  readonly queries: number;
  readonly registries: readonly string[];
  /** What stays in the archived space. */
  readonly stays: readonly string[];
  /** Who reads the mirror and cannot open the team's space. */
  readonly readers: readonly string[];
  /** Why it cannot start. */
  readonly blocks: readonly string[];
}

/** A list the hub ships, moved with its items: into one of the team's, or a new one at an address. */
export interface BuiltinMove {
  readonly kind: KindRow;
  readonly into?: KindRow;
  readonly slug?: string;
}

/** Where every type of a mirror goes. */
export interface TypeMoves {
  readonly carried: readonly { readonly kind: KindRow; readonly slug: string }[];
  readonly merges: readonly Merge[];
  readonly builtins: readonly BuiltinMove[];
}

/** The addresses in a space a moving thing may not take: its documents, its lists, and every place a document there held before (VAN-3045). */
async function takenIn(db: Db, workspaceId: string): Promise<Set<string>> {
  const rows = await db.query<{ slug: string }>(
    `select slug from documents where workspace_id = $1
     union select split_part(address, '/', 2) from item_kinds where workspace_id = $1
     union select a.name from thing_aliases a join things t on t.id = a.thing_id and t.deleted_at is null where a.kind = 'document' and a.home_id = $1`,
    [workspaceId],
  );
  return new Set([...rows.map((r) => r.slug), DASHBOARDS]);
}

/** A slug free in the team's space: the thing's own, else that under the mirror's name. */
function free(taken: Set<string>, mirror: string, slug: string): string {
  let at = slug;
  for (let n = 1; taken.has(at); n++) at = n === 1 ? `${mirror}-${slug}` : `${mirror}-${slug}-${n}`;
  taken.add(at);
  return at;
}

const kindsOf = (db: Db, workspaceId: string): Promise<KindRow[]> => db.query<KindRow>('select * from item_kinds where workspace_id = $1 order by created_at, address', [workspaceId]);

/** The documents of a space, each with the slug it takes in the other. */
export async function documentMoves(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow, left: readonly string[]): Promise<{ id: string; slug: string; to: string }[]> {
  const docs = await db.query<{ id: string; slug: string }>('select id, slug from documents where workspace_id = $1 and id <> all($2::text[]) order by created_at, id', [mirror.id, left]);
  const taken = await takenIn(db, sister.id);
  return docs.map((d) => ({ ...d, to: free(taken, mirror.slug, d.slug) }));
}

/** Where each type goes: whole, into the one the team keeps for the same job (VAN-3103), or, for a list the hub ships, with its items alone. */
export async function typeMoves(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow): Promise<TypeMoves> {
  const theirs = await kindsOf(db, sister.id);
  const mine = await kindsOf(db, mirror.id);
  const merges: Merge[] = [];
  const builtins: BuiltinMove[] = [];
  const whole: KindRow[] = [];
  const held = new Set((await db.query<{ kind_id: string }>('select distinct kind_id from item_rows where workspace_id = $1', [mirror.id])).map((r) => r.kind_id));
  for (const k of mine) {
    const job = jobOf(k.definition);
    const same = job && theirs.find((x) => jobOf(x.definition) === job);
    if (same) {
      if (k.document_id || held.has(k.id)) merges.push(await mergeOf(db, k, same));
    } else if (k.document_id) whole.push(k);
    else if (held.has(k.id)) builtins.push({ kind: k, ...(theirs.some((x) => x.builtin === k.builtin) ? { into: theirs.find((x) => x.builtin === k.builtin)! } : { slug: kindSlug(k) }) });
  }
  const docs = new Map((await documentMoves(db, mirror, sister, merges.flatMap((m) => (m.from.document_id ? [m.from.document_id] : [])))).map((d) => [d.id, d.to]));
  const taken = new Set([...(await takenIn(db, sister.id)), ...docs.values()]);
  return { carried: whole.map((kind) => ({ kind, slug: docs.get(kind.document_id!)! })), merges, builtins: builtins.map((b) => (b.into ? b : { ...b, slug: free(taken, mirror.slug, b.slug!) })) };
}

/** Each dashboard with the slug it takes; the mirror's Overview is a dashboard like any other there. */
export async function dashboardMoves(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow): Promise<{ id: string; slug: string; to: string; name: string }[]> {
  const mine = await db.query<{ id: string; slug: string; name: string }>('select id, slug, name from dashboards where workspace_id = $1 order by created_at, slug', [mirror.id]);
  const taken = new Set([OVERVIEW, ...(await db.query<{ slug: string }>('select slug from dashboards where workspace_id = $1', [sister.id])).map((r) => r.slug)]);
  return mine.map((d) => ({ ...d, to: free(taken, mirror.slug, d.slug), name: d.slug === OVERVIEW ? `${mirror.name} overview`.slice(0, 120) : d.name }));
}

/** Why the move cannot start, each as one line for the mirror's owner. */
async function blocksOf(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow, types: TypeMoves): Promise<string[]> {
  const out: string[] = [];
  if (sister.disabled_at) out.push(`${sister.slug} is archived; restore it, or name another space for the work to go to`);
  else if (sister.read_only) out.push(`${sister.slug} is read-only; its owner opens it to writes first`);
  await mayGo(db, mirror.org_id, { userId: 'worker', inSession: false }, { label: `the work of ${mirror.slug}` }, mirror, sister).catch((err: unknown) => void out.push((err as Error).message));
  if (await maybe(db, 'select 1 as x from workspaces where area_of = $1 and disabled_at is null', [mirror.id])) out.push(`${mirror.slug} has areas of its own; each one's steward moves its things out and removes it first`);
  for (const m of types.merges) {
    if (m.problem) out.push(m.problem);
    const on = await db.query<{ address: string }>("select address from item_kinds where org_id = $1 and definition ->> 'baseId' = $2 order by address", [mirror.org_id, m.from.id]);
    if (on.length) out.push(`${on.map((k) => k.address).join(', ')} build${on.length === 1 ? 's' : ''} on ${m.from.address}, which joins ${m.into.address}; give ${on.length === 1 ? 'it' : 'them'} another base first`);
  }
  return out;
}

const SUBJECT = "coalesce(u.email, u.display_name, t.name, case g.subject_kind when 'org' then 'everyone in the organization' else g.subject_id end)";

/** Who reads the mirror by a grant and has none on the team's space. */
async function readersLost(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow): Promise<string[]> {
  const rows = await db.query<{ who: string }>(
    `select distinct ${SUBJECT} as who from grants g
       left join users u on g.subject_kind = 'user' and u.id = g.subject_id
       left join teams t on g.subject_kind = 'team' and t.id = g.subject_id
      where g.workspace_id = $1 and u.disabled_at is null
        and not (g.subject_kind = 'user' and g.subject_id is not distinct from $3)
        and not exists (select 1 from grants s where s.workspace_id = $2 and (s.subject_kind = 'org' or (s.subject_kind = g.subject_kind and s.subject_id = g.subject_id) or (g.subject_kind = 'user' and s.subject_kind = 'team' and exists (select 1 from team_members tm where tm.team_id = s.subject_id and tm.user_id = g.subject_id))))
      order by 1`,
    [mirror.id, sister.id, sister.owner_user_id],
  );
  return rows.map((r) => r.who);
}

/** What the cutover of a mirror into its team's space does, worked out as the hub stands now. */
export async function foldPlan(db: Db, mirror: WorkspaceRow, sister: WorkspaceRow, m: Pick<MirrorRow, 'source_id'>): Promise<FoldPlan> {
  const types = await typeMoves(db, mirror, sister);
  const own = (await maybe<{ series_id: string | null }>(db, 'select series_id from workspaces where id = $1', [sister.id]))?.series_id ?? null;
  const choice = own ? undefined : await seriesChoice(db, sister);
  const series = own ?? choice?.adopt?.series_id ?? null;
  const code = choice ? choice.code : await codeOf(db, series!);
  const next = series ? Number((await db.query<{ n: number }>('select next_number as n from key_series where id = $1', [series]))[0]!.n) : 1;
  const items = await db.query<{ key: string; kind_id: string }>('select key, kind_id from item_rows where workspace_id = $1 and series_id is distinct from $2 order by created_at, number, id', [mirror.id, series]);
  const documents = await documentMoves(db, mirror, sister, types.merges.flatMap((x) => (x.from.document_id ? [x.from.document_id] : [])));
  const at = (slug: string): string => `${sister.slug}/${slug}`;
  const mine = await kindsOf(db, mirror.id);
  const connectors = await db.query<{ name: string }>('select name from sources where workspace_id = $1 and id is distinct from $2 order by name', [mirror.id, m.source_id]);
  const jobs = Number((await db.query<{ n: number }>('select count(*)::int as n from job_installs where workspace_id = $1', [mirror.id]))[0]!.n);
  return {
    mirror: mirror.slug,
    into: { slug: sister.slug, name: sister.name },
    code,
    items: items.map((i, n) => ({ from: i.key, to: `${code}-${next + n}` })),
    documents: documents.map((d) => ({ from: `${mirror.slug}/${d.slug}`, to: at(d.to) })),
    types: [...types.carried.map((k) => ({ from: k.kind.address, to: at(k.slug) })), ...types.builtins.map((b) => ({ from: b.kind.address, to: b.into?.address ?? at(b.slug!) }))],
    merges: types.merges.map((x) => ({ from: x.from.address, into: x.into.address, items: x.states.reduce((n, s) => n + s.items, 0), states: x.states, gains: x.gains, renamed: Object.entries(x.labels).flatMap(([l, to]) => (to.label === l ? [] : [{ from: l, to: to.label }])), rules: x.rules })),
    dashboards: (await dashboardMoves(db, mirror, sister)).map((d) => ({ from: d.slug, to: d.to })),
    boards: mine.reduce((n, k) => n + boardViewsAt(mirror.settings, k.address).length, 0),
    queries: Number((await db.query<{ n: number }>('select count(*)::int as n from saved_queries where workspace_id = $1', [mirror.id]))[0]!.n),
    registries: (await db.query<{ prefix: string }>('select prefix from decision_registries where workspace_id = $1 order by prefix', [mirror.id])).map((r) => r.prefix),
    stays: [...connectors.map((c) => `connector ${c.name}`), ...(jobs ? [`${jobs} installed job${jobs === 1 ? '' : 's'}`] : [])],
    readers: await readersLost(db, mirror, sister),
    blocks: await blocksOf(db, mirror, sister, types),
  };
}

/** How many things a line names before it counts the rest. */
const FEW = 20;
const some = (list: readonly string[], few = FEW): string => `${list.slice(0, few).join(', ')}${list.length > few ? `, and ${list.length - few} more` : ''}`;
const pair = (m: FoldMove): string => `${m.from} is ${m.to}`;

/** The plan as an agent and a person read it, a few of each thing named and the rest counted. */
export function foldText(p: FoldPlan, started = false): string {
  const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
  return [
    p.blocks.length ? `${p.mirror} cannot move into ${p.into.slug} yet:\n${p.blocks.map((b) => `- ${b}`).join('\n')}` : started ? `everything in ${p.mirror} is moving into ${p.into.slug} (${p.into.name}), and then ${p.mirror} is archived` : `switching ${p.mirror} over moves everything in it into ${p.into.slug} (${p.into.name}) and archives ${p.mirror}; nothing is written yet`,
    p.items.length ? `${count(p.items.length, 'item')} take${p.items.length === 1 ? 's' : ''} the code ${p.code}; each old key still finds its item: ${some(p.items.map(pair))}` : 'it holds no item',
    ...(p.types.length ? [`types that move whole, with their stages, rules, and boards: ${some(p.types.map(pair))}`] : []),
    ...p.merges.map((m) => `${m.from} joins ${m.into}, as a space keeps one of its sort: ${count(m.items, 'item')}${m.states.length ? `, in these stages: ${m.states.map((s) => `${s.from} becomes ${s.to} (${s.items})`).join(', ')}` : ''}${m.gains.length ? `; ${m.into} gains ${some(m.gains)}` : ''}${m.renamed.length ? `; fields kept under a new name: ${m.renamed.map(pair).join(', ')}` : ''}${m.rules.length ? `; its rules end: ${some(m.rules)}` : ''}`),
    `also moves: ${[count(p.documents.length, 'document'), count(p.boards, 'board view'), count(p.dashboards.length, 'dashboard'), count(p.queries, 'saved query', 'saved queries'), ...(p.registries.length ? [`decisions ${p.registries.join(', ')}`] : [])].join(', ')}`,
    ...(p.dashboards.some((d) => d.from !== d.to) ? [`dashboards with a new address: ${some(p.dashboards.filter((d) => d.from !== d.to).map(pair))}`] : []),
    ...(p.stays.length ? [`stays in the archived space: ${some(p.stays)}`] : []),
    ...(p.readers.length ? [`reads ${p.mirror} and cannot open ${p.into.slug}, until someone lets them in: ${some(p.readers)}`] : []),
  ].join('\n');
}
