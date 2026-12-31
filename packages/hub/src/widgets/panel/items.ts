/**
 * A panel of the hub's own items (`source: { items: { query } }`): the item
 * query language the items API and the Work tab read, across every
 * workspace the person may open, mirrors included, read as the person who
 * opens the dashboard. A view that adds up (a number's total, a chart, a
 * table grouped by a column) is counted in Postgres over every match, never
 * over the rows a panel holds; any other view reads the rows it shows.
 * `team` on the view lists every member of a team along a person column,
 * those with nothing at zero. Pure of any page: the hub reads, and the
 * panel's view shapes what it answers.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { badRequest } from '../../http.ts';
import { timeZone } from '../../day.ts';
import { reachOf, visibleWhere } from '../../tracking/access.ts';
import { compileQuery } from '../../tracking/query-compile.ts';
import { itemWhere } from '../../tracking/where.ts';
import { orderOf } from '../../tracking/list-order.ts';
import { factWhere } from '../../tracking/facts.ts';
import { kindIsNamed, kindNames } from '../../tracking/kinds.ts';
import { people } from '../../tracking/item-turn.ts';
import { teamsNamed } from '../../tracking/owner.ts';
import { itemHref } from '../../web/item-href.ts';
import { isChartKind } from '@vantage/render/chart';
import type { Frame, FrameColumn, FrameRow, LinkCell } from './frame.ts';
import { ysOf } from './names.ts';
import type { ItemsSource, PanelView } from './spec.ts';
import { refuseAddedUp, toldColumns } from './tells.ts';

/** The columns every items panel may name, beside `labels.<name>` and `linked.<kind>`. */
export const ITEM_FIELDS = ['key', 'title', 'workspace', 'kind', 'state', 'since', 'updated', 'quiet', 'owner', 'holder', 'asker'] as const;
type ItemField = (typeof ITEM_FIELDS)[number];
/** The columns a rows panel shows when its source names none. */
const SHOWN = ['key', 'title', 'state', 'owner', 'updated'] as const;
/** A person column: its value is a person, said by their name, or nobody. */
const PEOPLE = new Set(['owner', 'holder', 'asker']);
/** What a person column says where nobody is named. */
export const NOBODY = 'Nobody';
/** The most groups one panel counts. */
const GROUPS_MOST = 500;

const TITLES: Readonly<Record<ItemField, string>> = { key: 'Key', title: 'Title', workspace: 'Workspace', kind: 'Kind', state: 'State', since: 'In its state since', updated: 'Updated', quiet: 'Quiet', owner: 'Owner', holder: 'Holder', asker: 'Asker' };
const KIND: Partial<Record<ItemField, string>> = { since: 'date', updated: 'date', quiet: 'boolean' };

type Column = { readonly id: string; readonly field: ItemField } | { readonly id: string; readonly label: string } | { readonly id: string; readonly linked: string };

/** A column by its name, or a refusal that says which names there are. */
function columnOf(id: string): Column {
  if ((ITEM_FIELDS as readonly string[]).includes(id)) return { id, field: id as ItemField };
  const label = /^labels\.(.+)$/.exec(id)?.[1];
  if (label) return { id, label };
  const linked = /^linked\.(.+)$/.exec(id)?.[1];
  if (linked) return { id, linked };
  throw badRequest(`an items panel has no column "${id}": it reads ${ITEM_FIELDS.join(', ')}, labels.<name>, and linked.<kind>`);
}

const columnTitle = (c: Column): string => ('field' in c ? TITLES[c.field] : 'label' in c ? c.label : c.linked);

/** A column's value in SQL, over items `i`, kinds `k`, and workspaces `w`; `h` is a holder where the read unnests them. */
function sqlOf(c: Column, params: unknown[], grouped: boolean): string {
  const put = (v: unknown): string => `$${params.push(v)}`;
  if ('label' in c) return `(i.labels ->> ${put(c.label)})`;
  if ('linked' in c) throw badRequest(`${c.id} lists items, so it is a column of rows: a panel adds no rows up by it`);
  switch (c.field) {
    case 'key':
      return 'i.key';
    case 'title':
      return 'i.title';
    case 'workspace':
      return 'w.name';
    case 'kind':
      return 'k.name';
    case 'state':
      return "coalesce((select s ->> 'text' from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state limit 1), i.state)";
    case 'since':
      return `to_char(i.state_since at time zone ${put(timeZone())}, 'YYYY-MM-DD')`;
    case 'updated':
      return `to_char(i.active_at at time zone ${put(timeZone())}, 'YYYY-MM-DD')`;
    case 'quiet':
      return `coalesce(${factWhere('quiet')}, false)`;
    case 'owner':
      return "case when i.owner_kind is not null then i.owner_kind || ':' || i.owner_id end";
    case 'holder':
      return grouped ? 'h.id' : 'i.holders';
    case 'asker':
      return 'i.asker_id';
  }
}

/** A user's name in SQL, as `namesOf` reads it, by the id `id` holds. */
const userName = (id: string): string => `(select coalesce(u.display_name, u.email, u.subject) from users u where u.id = ${id})`;

/** What a rows panel orders a column by: a person column by the name it shows (the first holder's), any other by its value. */
function sortOf(c: Column, params: unknown[]): string {
  if (!('field' in c)) return sqlOf(c, params, false);
  switch (c.field) {
    case 'owner':
      return `case when i.owner_kind = 'team' then (select t.name from teams t where t.id = i.owner_id) else ${userName('i.owner_id')} end`;
    case 'holder':
      return userName("i.holders ->> 0");
    case 'asker':
      return userName('i.asker_id');
    case 'since':
      return 'i.state_since';
    case 'updated':
      return 'i.active_at';
    default:
      return sqlOf(c, params, false);
  }
}

/** A number column's total in SQL: a label's value read as a number where it holds one. */
function totalOf(c: Column, total: string, params: unknown[]): string {
  if (!('label' in c)) throw badRequest(`an items panel adds up numbers from labels.<name>; ${c.id} holds none`);
  const v = `(i.labels ->> $${params.push(c.label)})`;
  return `${total}(case when ${v} ~ '^-?[0-9]+(\\.[0-9]+)?$' then ${v}::numeric end)`;
}

/** Names of people and teams, by the ids a person column holds (`user:<id>` or `team:<id>` for an owner). */
async function namesOf(ctx: AppContext, orgId: string, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  const teams = want.filter((x) => x.startsWith('team:')).map((x) => x.slice(5));
  const users = want.map((x) => (x.startsWith('user:') ? x.slice(5) : x)).filter((x) => !x.startsWith('team:'));
  const named = users.length ? await ctx.dbRead.query<{ id: string; name: string | null }>('select id, coalesce(display_name, email, subject) as name from users where id = any($1::text[])', [users]) : [];
  const out = new Map<string, string>(named.flatMap((u) => (u.name ? [[u.id, u.name] as const, [`user:${u.id}`, u.name] as const] : [])));
  // A connector or anyone the users table does not name reads as the hub says them elsewhere.
  for (const [id, name] of await people(ctx, users.filter((u) => !out.has(u)))) out.set(id, name);
  if (teams.length) for (const t of await ctx.dbRead.query<{ id: string; name: string }>('select id, name from teams where org_id = $1 and id = any($2::text[])', [orgId, teams])) out.set(`team:${t.id}`, t.name);
  return out;
}

/** A team's members, by user id and name, in name order: the team as the hub names it, or a team of the tree; refused when the hub has neither. */
async function membersOf(ctx: AppContext, orgId: string, name: string): Promise<{ readonly id: string; readonly name: string }[]> {
  const teams = await teamsNamed(ctx.dbRead, orgId, name);
  if (!teams.length) throw badRequest(`team: no team "${name}" in this hub: name a hub team by its slug, or a team of the scope tree by its key (vantage_outline scopes lists them)`);
  const rows = await ctx.dbRead.query<{ id: string; name: string | null }>('select distinct u.id, coalesce(u.display_name, u.email, u.subject) as name from team_members m join users u on u.id = m.user_id where m.team_id = any($1::text[])', [teams]);
  return rows.map((r) => ({ id: r.id, name: r.name ?? r.id })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether a view adds its rows up, and so is counted by the hub. */
export function addsUp(v: PanelView): boolean {
  if (v.show === 'stat' || v.show === 'gauge') return v.total !== undefined;
  if (isChartKind(v.show)) return true;
  return (v.show === 'table' || v.show === 'list') && v.x !== undefined && (v.total !== undefined || v.team !== undefined);
}

interface Read {
  readonly frame: Frame;
  readonly view?: PanelView;
}

/** What the query reads, as this person may see it: the filter in SQL, and the order its own sort names. */
async function filterOf(ctx: AppContext, p: Principal, query: string): Promise<{ readonly from: string; readonly where: string; readonly params: unknown[]; readonly order: string; readonly reach: Awaited<ReturnType<typeof reachOf>> }> {
  const reach = await reachOf(ctx, p);
  const { parsed, find } = await compileQuery(ctx, p, reach, query);
  if (parsed.change.length) throw badRequest('a panel only reads: its query changes nothing, so it takes no | and what follows');
  const { where, params } = await itemWhere(ctx, p, find, reach);
  const order = await orderOf(ctx, p, find, params, [...reach.roles.keys()]);
  return { from: `${find.discarded ? 'item_rows' : 'items'} i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id`, where: where.join(' and '), params, order, reach };
}

/** The panel's rows added up by the hub: a row for each group of x (and split), with its count or each y's total. */
async function grouped(ctx: AppContext, p: Principal, s: ItemsSource, v: PanelView): Promise<Read> {
  if (v.total === 'last') throw badRequest('an items panel adds up by count, sum, avg, min, or max');
  const f = await filterOf(ctx, p, s.query);
  const params = f.params;
  const by = [v.x, v.split].filter((x): x is string => x !== undefined && x !== '').map(columnOf);
  refuseAddedUp(v, by.map((c) => c.id));
  // A target is each group's most, drawn as a line beside the numbers.
  const target = v.target !== undefined ? columnOf(v.target) : undefined;
  const holders = by.some((c) => 'field' in c && c.field === 'holder');
  const ys = ysOf(v).map(columnOf);
  const counted = !ys.length || v.total === 'count' || v.total === undefined && !ys.length;
  const total = v.total ?? 'sum';
  const numbers = [...(counted ? ['count(*)::int'] : (v.split ? ys.slice(0, 1) : ys).map((y) => totalOf(y, total, params))), ...(target ? [totalOf(target, 'max', params)] : [])];
  const cols = by.map((c) => sqlOf(c, params, true));
  const sql = `select ${[...cols.map((c, i) => `${c} as g${i}`), ...numbers.map((n, i) => `${n} as n${i}`)].join(', ')} from ${f.from}${holders ? " left join lateral jsonb_array_elements_text(case when i.holders = '[]'::jsonb then '[null]'::jsonb else i.holders end) h(id) on true" : ''} where ${f.where}${cols.length ? ` group by ${cols.map((_, i) => i + 1).join(', ')} order by ${cols.length + 1} desc limit ${GROUPS_MOST}` : ''}`;
  const rows = await ctx.dbRead.query<Record<string, unknown>>(sql, params);
  const named = await namesOf(ctx, p.orgId, rows.flatMap((r) => by.map((c, i) => (PEOPLE.has(c.id) ? (r[`g${i}`] as string | null) : null))));
  const say = (c: Column, x: unknown): unknown => (PEOPLE.has(c.id) ? (x === null ? NOBODY : (named.get(String(x)) ?? String(x))) : x);
  const totalCols: FrameColumn[] = counted ? [{ id: 'rows', title: 'Items', kind: 'number' }] : (v.split ? ys.slice(0, 1) : ys).map((y) => ({ id: y.id, title: columnTitle(y), kind: 'number' }));
  const numberCols: FrameColumn[] = [...totalCols, ...(target ? [{ id: target.id, title: columnTitle(target), kind: 'number' }] : [])];
  const columns: FrameColumn[] = [...by.map((c) => ({ id: c.id, title: columnTitle(c), ...('field' in c && KIND[c.field] ? { kind: KIND[c.field]! } : {}) })), ...numberCols];
  let out: FrameRow[] = rows.map((r) => ({ key: JSON.stringify(by.map((_, i) => r[`g${i}`] ?? null)), values: [...by.map((c, i) => say(c, r[`g${i}`] ?? null)), ...numbers.map((_, i) => (r[`n${i}`] === null || r[`n${i}`] === undefined ? null : Number(r[`n${i}`])))] }));
  const y = counted ? 'rows' : totalCols.length === 1 ? totalCols[0]!.id : totalCols.map((c) => c.id);
  if (!by.length) {
    const { total: _t, x: _x, ...rest } = v;
    return { frame: { columns, rows: out, kept: Number(out[0]?.values[0] ?? 0) }, view: { ...rest, y, ...(counted ? {} : { total: total }) } };
  }
  const x = by[0]!;
  let order: string[] | undefined;
  if (v.team !== undefined) {
    if (!PEOPLE.has(x.id)) throw badRequest(`team lists a team's members along a person column: x is owner, holder, or asker, not ${x.id}`);
    const members = await membersOf(ctx, p.orgId, v.team);
    const sumOf = (name: string): number => out.filter((r) => r.values[0] === name).reduce((a, r) => a + (Number(r.values[by.length]) || 0), 0);
    const present = new Set(out.map((r) => r.values[0] as string));
    const zeros = members.filter((m) => !present.has(m.name)).map((m): FrameRow => ({ key: JSON.stringify([m.id]), values: [m.name, ...by.slice(1).map(() => null), ...numberCols.map(() => 0)] }));
    const team = new Set(members.map((m) => m.name));
    const rank = (name: string): number => (team.has(name) ? 0 : name === NOBODY ? 2 : 1);
    const names = [...new Set([...out.map((r) => r.values[0] as string), ...members.map((m) => m.name)])].sort((a, b) => rank(a) - rank(b) || sumOf(b) - sumOf(a) || a.localeCompare(b));
    order = names;
    // A member with nothing is a row of a table; a chart draws them from the order alone, so no series is made for them.
    const place = new Map(names.map((n, i) => [n, i]));
    out = [...out, ...(by.length === 1 ? zeros : [])].sort((a, b) => (place.get(a.values[0] as string) ?? 0) - (place.get(b.values[0] as string) ?? 0));
  }
  return { frame: { columns, rows: out, kept: out.length, ...(order ? { order } : {}) }, view: { ...v, y, total: 'sum' } };
}

/** The rows a panel shows, as many as it shows, with how many match: each opens its item. */
async function listed(ctx: AppContext, p: Principal, s: ItemsSource, v: PanelView, limit: number): Promise<Read> {
  const f = await filterOf(ctx, p, s.query);
  const params = f.params;
  // What the view's own words read is read too, whether or not the rows show it.
  const cols = [...new Set([...(s.fields?.length ? s.fields : SHOWN), ...toldColumns(v)])].map(columnOf);
  const plain = cols.filter((c) => !('linked' in c));
  // The count reads the filter's parameters alone: the order and the columns add their own after them.
  const filtered = params.length;
  const order = s.sort?.length ? `${s.sort.map((o) => `${sortOf(columnOf(o.field), params)} ${o.desc ? 'desc' : 'asc'} nulls last`).join(', ')}, i.key` : f.order;
  const kept = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from ${f.from} where ${f.where}`, params.slice(0, filtered)))[0]?.n ?? 0);
  const rows = await ctx.dbRead.query<Record<string, unknown> & { id: string; key: string; slug: string }>(`select i.id, i.key, w.slug, ${plain.map((c, n) => `${sqlOf(c, params, false)} as c${n}`).join(', ')} from ${f.from} where ${f.where} order by ${order} limit ${Math.max(1, Math.min(limit, 200))}`, params);
  const people = cols.some((c) => PEOPLE.has(c.id)) ? await namesOf(ctx, p.orgId, rows.flatMap((r) => plain.flatMap((c, n) => (PEOPLE.has(c.id) ? (Array.isArray(r[`c${n}`]) ? (r[`c${n}`] as string[]) : [r[`c${n}`] as string | null]) : [])))) : new Map<string, string>();
  const links = await linkedOf(ctx, f.reach, rows.map((r) => r.id), cols.flatMap((c) => ('linked' in c ? [c.linked] : [])));
  const valueOf = (c: Column, r: (typeof rows)[number]): unknown => {
    if ('linked' in c) return links.get(`${r.id}\n${c.linked}`) ?? [];
    const v = r[`c${plain.indexOf(c)}`];
    if ('field' in c && c.field === 'key') return { title: r.key, href: itemHref(r.slug, r.key) } satisfies LinkCell;
    if (!PEOPLE.has(c.id)) return v ?? null;
    if (Array.isArray(v)) return v.length ? v.map((x: string) => people.get(x) ?? x) : NOBODY;
    return v === null || v === undefined ? NOBODY : (people.get(String(v)) ?? String(v));
  };
  return {
    frame: {
      columns: cols.map((c) => ({ id: c.id, title: columnTitle(c), ...('field' in c && KIND[c.field] ? { kind: KIND[c.field]! } : {}) })),
      rows: rows.map((r) => ({ key: r.key, href: itemHref(r.slug, r.key), values: cols.map((c) => valueOf(c, r)) })),
      kept,
    },
  };
}

/** The items linked to each row's item, either way, of each kind named, that this reader may see: by `<item id>\n<kind>`. */
async function linkedOf(ctx: AppContext, reach: Awaited<ReturnType<typeof reachOf>>, ids: readonly string[], kinds: readonly string[]): Promise<Map<string, LinkCell[]>> {
  const out = new Map<string, LinkCell[]>();
  if (!ids.length || !kinds.length) return out;
  for (const kind of new Set(kinds)) {
    const vis = visibleWhere(reach, 3);
    const rows = await ctx.dbRead.query<{ at: string; key: string; title: string; slug: string }>(
      `select e.at, i.key, i.title, w.slug
         from (select l.item_id as at, l.target as other from item_links l where l.item_id = any($1::text[]) union select l.target, l.item_id from item_links l where l.target = any($1::text[])) e
         join items i on i.id = e.other join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where ${kindIsNamed('k', 2)} and ${vis.sql}
        order by i.key`,
      [ids, kindNames([kind]), ...vis.params],
    );
    for (const r of rows) {
      const at = `${r.at}\n${kind}`;
      out.set(at, [...(out.get(at) ?? []), { title: `${r.key} ${r.title}`, href: itemHref(r.slug, r.key) }]);
    }
  }
  return out;
}

/** An items panel's frame, and the view that shapes it where the hub already added its rows up. */
export async function itemRows(ctx: AppContext, p: Principal, s: ItemsSource, v: PanelView, limit: number): Promise<Read> {
  return addsUp(v) ? grouped(ctx, p, s, v) : listed(ctx, p, s, v, limit);
}
