/**
 * What the palette finds as a person types (VAN-5017): spaces, items,
 * records, documents, and people the reader may see, a few of each, by
 * what they have typed so far. A key matches as it begins ("VANR-1"
 * finds VANR-12); a word matches anywhere in a name or title. Every list
 * reads through the reader's own access: their workspaces, and the item
 * reach the tracker's find applies. An item says its state in its kind's
 * words, and a hit that narrows a work list names the clause it adds
 * (VAN-5044): items under an item, items resting on a record, items in a
 * space, items a person owns. Typed text that reads as a query (`state:
 * ready space: platform`) is the query every list bar takes: it answers the
 * items it names and how many, in place of the word matches.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { likeText } from '../db/db.ts';
import { find, type Row } from '../tracking/read.ts';
import { typedColumn, typedQuery } from '../tracking/typed.ts';
import { readsAsQuery } from '../tracking/query.ts';
import { runQuery } from '../tracking/query-read.ts';
import { kindsIn, stateOf } from '../tracking/kinds.ts';
import { refOf } from '../decisions/repo.ts';
import { recordUrl } from '../decisions/read.ts';
import { itemUrl } from '../web/work-views.ts';
import { pageHref } from '../web/orchestrate-page-model.ts';
import { spaceName } from '../web/library.ts';
import { familyFor } from '@vantage/render';
import { whoOf, type Who } from '../auth/address.ts';
import type { DocumentForm } from '../documents/form.ts';
import type { StateClass } from '@vantage/model';
import { accessView, documentShown } from '../access/narrowing.ts';
import { guideHits } from '../guide/hits.ts';
import { orgHits } from '../guide/org.ts';
import { quotesSearch } from '../searches/rules.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';

/** How many of each kind one answer holds; the full search page has the rest. */
export const PALETTE_EACH = 5;
/** How many pages of Vantage's own guide stand under the documents. */
const GUIDE_EACH = 3;

export type PaletteMark =
  | { readonly ring: StateClass }
  | { readonly seal: string }
  | { readonly icon: 'diagram' | 'page' | 'book' | 'deck' | 'road' | 'gear' | 'sticky' | 'layers' }
  | { readonly space: string; readonly letter: string; readonly fam: string }
  | { readonly person: Who };

export interface PaletteHit {
  /** The thing's key, shown as a key chip: an item's or a record's. */
  readonly key?: string;
  readonly title: string;
  readonly href: string;
  /** Where it lives: its space's name. */
  readonly where?: string;
  /** An item's state, in its kind's words. */
  readonly state?: string;
  /** The clause it adds to a work list's query, when it narrows one: `under: BCN-4`. */
  readonly filter?: string;
  readonly mark: PaletteMark;
  /** A person whose name starts with what was typed: they lead the answer. */
  readonly first?: true;
  /** It quotes the words of searches that found nothing, so it is no answer to one (VAN-3127). */
  readonly quotes?: true;
}

/** What a typed query names: how many items, the first few, or why the hub cannot read it. */
export interface PaletteQuery {
  readonly total: number;
  readonly rows: readonly PaletteHit[];
  /** The kind's name, when every row shown is of one kind. */
  readonly kind?: string;
  readonly error?: string;
}

export interface PaletteAnswer {
  readonly q: string;
  /** Present when the typed text reads as a query. */
  readonly query?: PaletteQuery;
  readonly spaces: readonly PaletteHit[];
  readonly items: readonly PaletteHit[];
  readonly records: readonly PaletteHit[];
  readonly docs: readonly PaletteHit[];
  readonly people: readonly PaletteHit[];
  /** The themes work gathers under (VAN-3180): epics, sprints, and tags, each opening Orchestrate where it is. */
  readonly epics: readonly PaletteHit[];
  readonly sprints: readonly PaletteHit[];
  readonly tags: readonly PaletteHit[];
}

/** The mark each form of document wears in the palette and on the search page. */
export const PALETTE_ICON: Record<DocumentForm, 'diagram' | 'page' | 'book' | 'deck' | 'road' | 'gear' | 'sticky'> = { board: 'sticky', diagram: 'diagram', pages: 'page', guide: 'book', deck: 'deck', roadmap: 'road', style: 'gear', kind: 'gear' };

/** An item as a hit: its key, title, space, and state in its kind's words. */
async function itemHits(ctx: AppContext, p: Principal, rows: readonly Row[], ids: readonly string[], names: ReadonlyMap<string, string>): Promise<PaletteHit[]> {
  if (!rows.length) return [];
  const defs = new Map((await kindsIn(ctx.dbRead, p.orgId, [...ids])).map((k) => [k.address, k.definition]));
  const words = (kind: string, state: string): string => {
    const def = defs.get(kind);
    return (def && stateOf(def, state)?.text) ?? state;
  };
  return rows.map((r) => ({ key: r.key, title: r.title, href: itemUrl(r.workspace, r.key), where: names.get(r.workspace) ?? r.workspace, state: words(r.kind, r.state), filter: `under: ${r.key}`, mark: { ring: r.class }, ...(quotesSearch(r.labels) ? { quotes: true as const } : {}) }));
}

/** The items a typed query names, the first `each` of them, or the hub's words for why it cannot read it. */
async function queryHits(ctx: AppContext, p: Principal, text: string, each: number, ids: readonly string[], names: ReadonlyMap<string, string>): Promise<PaletteQuery> {
  try {
    const a = await runQuery(ctx, p, text, { publicly: true, limit: each });
    const kinds = new Set(a.rows.map((r) => r.kindName));
    return { total: a.total, rows: await itemHits(ctx, p, a.rows, ids, names), ...(kinds.size === 1 ? { kind: [...kinds][0]! } : {}) };
  } catch (err) {
    return { total: 0, rows: [], error: err instanceof Error ? err.message : 'That query does not read.' };
  }
}

/** The items a typed name finds: what the reader reads whole, the newest change first, then the requests they read in public, whose changes are their team's to know. */
async function typedItems(ctx: AppContext, p: Principal, typed: string, limit: number): Promise<readonly Row[]> {
  const [whole, shown] = await Promise.all([find(ctx, p, typedQuery(typed, limit, 'updated')), find(ctx, p, { ...typedQuery(typed, limit, 'created'), publicly: true })]);
  return [...whole.rows, ...shown.rows.filter((r) => r.public)].slice(0, limit);
}

/** What `typed` finds, `each` of every kind at most: a few for the palette, more for the search page. */
export async function paletteSearch(ctx: AppContext, p: Principal, typed: string, each: number = PALETTE_EACH): Promise<PaletteAnswer> {
  const q = typed.trim().slice(0, 100);
  const empty: PaletteAnswer = { q, spaces: [], items: [], records: [], docs: [], people: [], epics: [], sprints: [], tags: [] };
  if (!q) return empty;
  const workspaces = await memberWorkspaces(ctx.dbRead, p);
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const ids = workspaces.map((w) => w.id);
  if (readsAsQuery(typed)) return { ...empty, query: await queryHits(ctx, p, typed.trim(), each, ids, names) };
  const like = `%${likeText(q)}%`;
  const starts = `${likeText(q)}%`;
  const lower = q.toLowerCase();

  const spaces: PaletteHit[] = workspaces
    .filter((w) => names.get(w.slug)!.toLowerCase().includes(lower) || w.slug.includes(lower))
    .sort((a, b) => Number(!names.get(a.slug)!.toLowerCase().startsWith(lower)) - Number(!names.get(b.slug)!.toLowerCase().startsWith(lower)) || names.get(a.slug)!.localeCompare(names.get(b.slug)!))
    .slice(0, each)
    .map((w) => ({ title: names.get(w.slug)!, href: `/w/${encodeURIComponent(w.slug)}`, filter: `workspace: ${w.slug}`, mark: { space: w.slug, letter: names.get(w.slug)!.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase(), fam: familyFor(w.slug) } }));

  const [own, items, records, docs, people, themes] = await Promise.all([
    orgHits(ctx, p, q, GUIDE_EACH),
    typedItems(ctx, p, q, each),
    ids.length
      ? ctx.dbRead.query<{ prefix: string; number: number; title: string; status: string; wslug: string }>(
          `select r.prefix, d.number, d.title, d.status, w.slug as wslug
             from decisions d join decision_registries r on r.id = d.registry_id join workspaces w on w.id = r.workspace_id
            where r.workspace_id = any($1::text[]) and (r.prefix || '-' || lpad(d.number::text, 4, '0') ilike $2 or d.title ilike $3)
            order by (r.prefix || '-' || lpad(d.number::text, 4, '0') ilike $2) desc, d.updated_at desc nulls last limit $4`,
          [ids, starts, like, each],
        )
      : Promise.resolve([]),
    ids.length
      ? ctx.dbRead.query<{ slug: string; name: string; form: DocumentForm | null; wslug: string }>(
          `select d.slug, d.name, d.form, w.slug as wslug from documents d join workspaces w on w.id = d.workspace_id ${accessView('$1', '$5', '$6')}
            where d.workspace_id = any($1::text[]) and (d.name ilike $2 or d.slug ilike $2) and coalesce(d.form, 'diagram') <> 'kind' and ${documentShown('d')}
            order by (d.name ilike $3) desc, d.updated_at desc limit $4`,
          [ids, like, starts, each, p.userId, [...p.teamIds]],
        )
      : Promise.resolve([]),
    peopleHits(ctx, p, q, like, starts, each),
    themesOf(ctx, p, ids, q, each, names),
  ]);

  return {
    q,
    spaces,
    items: await itemHits(ctx, p, items, ids, names),
    records: records.map((r) => ({ key: refOf(r), title: r.title, href: recordUrl(r.wslug, refOf(r)), where: names.get(r.wslug) ?? r.wslug, filter: `rests-on: ${refOf(r)}`, mark: { seal: r.status } })),
    docs: [...docs.map((d): PaletteHit => ({ title: d.name, href: `/w/${encodeURIComponent(d.wslug)}/${encodeURIComponent(d.slug)}`, where: names.get(d.wslug) ?? d.wslug, mark: { icon: PALETTE_ICON[d.form ?? 'diagram'] } })), ...[...own, ...guideHits(q, GUIDE_EACH)].slice(0, GUIDE_EACH).map((h): PaletteHit => ({ title: h.title, href: h.href, where: 'Vantage guide', mark: { icon: 'book' } }))],
    ...themes,
    people,
  };
}

/** The people whose name, address, or a thing to ask them about holds what was typed, whoever's name it starts first. Each opens their own page (VAN-5102). */
async function peopleHits(ctx: AppContext, p: Principal, q: string, like: string, starts: string, each: number): Promise<PaletteHit[]> {
  const rows = await ctx.dbRead.query<{ id: string; name: string | null; email: string | null; role: string | null; team: string | null; first: boolean; named: boolean; topic: string | null }>(
    `select u.id, btrim(u.display_name) as name, lower(u.email) as email, r.role, r.team, a.topic, m.named,
            coalesce(u.display_name ilike $3 or u.display_name ilike $4 or u.email ilike $3, false) as first
       from users u
       left join person_roles r on r.org_id = u.org_id and r.user_id = u.id
       left join lateral (select t as topic from person_prefs f cross join jsonb_array_elements_text(f.value -> 'ask') t where f.user_id = u.id and f.name = 'profile.about' and t ilike $2 limit 1) a on true
       cross join lateral (select coalesce(u.display_name ilike $2 or u.email ilike $2, false) as named) m
      where u.org_id = $1 and u.disabled_at is null and (m.named or a.topic is not null)
      order by first desc, m.named desc, coalesce(u.display_name, u.email), u.id limit $5`,
    [p.orgId, like, starts, `% ${starts}`, each],
  );
  return rows.map((u) => {
    const name = u.name || u.email || 'Someone';
    const where = u.named ? [u.role, u.team].filter(Boolean).join(', ') : `Ask about ${u.topic}`;
    // One letter starts too many names to lead with.
    return { title: name, href: `/people/${encodeURIComponent(u.id)}`, ...(where ? { where } : {}), ...(u.first && q.length > 1 ? { first: true as const } : {}), ...(u.email ? { filter: `owner: ${u.email}` } : {}), mark: { person: whoOf(u.email, name) } };
  });
}

/** Where Orchestrate opens on one epic, on its map, or on one plan, across everything the reader may see. */
const epicAt = (key: string): string => pageHref('/orchestrate', 'everything', { tab: 'map', in: key });
const planAt = (key: string): string => pageHref('/orchestrate', 'everything', { tab: 'plans', at: key });

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The epics, sprints, and tags whose names hold what was typed, each with where it stands. */
async function themesOf(ctx: AppContext, p: Principal, ids: readonly string[], q: string, each: number, names: ReadonlyMap<string, string>): Promise<Pick<PaletteAnswer, 'epics' | 'sprints' | 'tags'>> {
  if (!ids.length) return { epics: [], sprints: [], tags: [] };
  const vis = visibleWhere(await reachOf(ctx, p), 6);
  const args = [p.orgId, [...ids], `%${likeText(q)}%`, `${likeText(q)}%`, each, ...vis.params];
  const [key, title, short] = ['i.key', 'i.title', "(i.labels ->> 'short')"].map((c) => typedColumn(c, q));
  const [epics, sprints, tags] = await Promise.all([
    ctx.dbRead.query<{ key: string; title: string; short: string | null; class: StateClass; workspace: string; n: string | number; done: string | number }>(
      `select i.key, i.title, i.labels ->> 'short' as short, i.class, w.slug as workspace,
              (select count(*) from items x where x.parent_id = i.id) as n, (select count(*) from items x where x.parent_id = i.id and x.class = 'done') as done
         from items i join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.kind_id = any(array(select x.id from item_kinds x where x.org_id = $1 and x.root = 'roadmap-item')) and i.parent_id is null and i.class <> 'parked'
          and (${title} ilike $3 or ${short} ilike $3 or ${key} ilike $4) and ${vis.sql}
        order by (i.class = 'done'), (i.title ilike $4 or i.labels ->> 'short' ilike $4) desc, i.updated_at desc, i.key limit $5`,
      args,
    ),
    ctx.dbRead.query<{ key: string; title: string; class: StateClass; state: string; workspace: string; start: string | null; end: string | null; n: string | number }>(
      `select i.key, i.title, i.class, i.state, w.slug as workspace, i.labels ->> 'start' as start, i.labels ->> 'end' as end, (select count(*) from items x where x.plan_id = i.id) as n
         from items i join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.kind_id = any(array(select x.id from item_kinds x where x.org_id = $1 and x.root = 'plan')) and i.class <> 'parked' and (${title} ilike $3 or ${key} ilike $4) and ${vis.sql}
        order by (i.class = 'done'), i.labels ->> 'end' desc nulls last limit $5`,
      args,
    ),
    ctx.dbRead.query<{ tag: string; n: string | number }>(
      `select t as tag, count(*) as n from items i cross join unnest(i.tags) t
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.tags <> '{}' and t ilike $3 and ${vis.sql}
        group by t order by (t ilike $4) desc, count(*) desc limit $5`,
      args,
    ),
  ]);
  const where = (slug: string): string => names.get(slug) ?? slug;
  const word = (r: { class: StateClass }): string => (r.class === 'done' ? 'closed' : r.class === 'in-progress' ? 'running' : 'draft');
  return {
    epics: epics.map((r) => ({ key: r.key, title: r.short ?? r.title, href: epicAt(r.key), where: `${where(r.workspace)} · ${Number(r.done)} of ${plural(Number(r.n), 'part')} shipped`, filter: `under: ${r.key}`, mark: { ring: r.class } })),
    sprints: sprints.map((r) => ({ key: r.key, title: r.title, href: planAt(r.key), where: `${where(r.workspace)} · ${word(r)} · ${plural(Number(r.n), 'item')}`, filter: `plan: ${r.key}`, mark: { ring: r.class } })),
    tags: tags.map((r) => ({ title: r.tag, href: `/search?q=${encodeURIComponent(`tag: ${r.tag}`)}`, where: `On ${plural(Number(r.n), 'item')}`, filter: `tag: ${r.tag}`, mark: { icon: 'layers' } })),
  };
}
