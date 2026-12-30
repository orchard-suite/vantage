/**
 * What changed each feature, as text (VAN-3201). `features` counts the
 * changes and the items of every feature in the spaces the reader opens,
 * and names the changes nothing places yet; `features/<key>` is one
 * feature's trail: its items, and each change newest first. A write to
 * `features` ties commits to what they changed, for the past and for a
 * commit that forgot its Feature line. The catalog keeps the feature
 * itself (VAN-5059); nothing here is a second list of them.
 */
import { parse } from 'yaml';
import { z } from 'zod';
import { REPOSITORY } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { accessibleWorkspaces, workspaceRole } from '../authz.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { audit } from '../audit.ts';
import { clockIn, timeZone } from '../day.ts';
import { itemHref } from '../web/item-href.ts';
import { allPlaces, factsOf, FEATURE_STATUS_WORDS } from './features.ts';
import { NO_FEATURE, placeNamed, setTies } from './feature-ties.ts';

export const FEATURES = 'features';
/** How far back `features` counts, in days. */
const DAYS = 90;
/** The most changes one feature's trail lists, and the most unplaced ones named. */
const CHANGES = 100;
const UNPLACED = 200;
/** The most commits one write ties. */
export const TIES_MAX = 1000;

/** The features an item's label names, as a list, in SQL. */
const LABELLED = "regexp_split_to_array(coalesce(i.labels ->> 'feature', ''), '\\s*,\\s*')";
/** A change is a feature or a fix; what else a commit says it is (a chore, a doc) changes no feature. */
export const CHANGE_SQL = "c.title ~* '^(feat|fix)(\\([^)]*\\))?!?:'";

interface Change {
  readonly repository: string;
  readonly sha: string;
  readonly at: Date;
  readonly title: string | null;
  readonly work: readonly string[];
}

const dayOf = (at: Date): string => clockIn(timeZone(), new Date(at)).day;
const changeLine = (c: Change): string => `- ${dayOf(c.at)} ${c.title ?? 'a change with no words kept'} (${c.repository}@${c.sha.slice(0, 9)})${c.work.length ? `, for ${c.work.join(', ')}` : ''}`;
const spacesOf = async (ctx: AppContext, p: Principal): Promise<string[]> => (await accessibleWorkspaces(ctx.dbRead, p)).map((w) => w.id);
const thing = async (address: string, text: string): Promise<{ address: string; version: string; text: string }> => ({ address, version: (await sha256(text)).slice(0, 16), text });

export async function featuresThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const spaces = await spacesOf(ctx, p);
  const rows = await ctx.dbRead.query<{ key: string; feats: number; fixes: number; items: number; open: number; last: Date | null }>(
    `with tied as (
       select x.key, c.sha, c.repository, c.at, c.title from repository_commits c
         cross join lateral (select unnest(c.features) as key union select unnest(${LABELLED}) from items i where i.org_id = c.org_id and i.key = any(c.work)) x
        where c.org_id = $1 and c.workspace_id = any($2::text[]) and c.at > now() - make_interval(days => $3) and ${CHANGE_SQL}),
     changed as (select key, count(*) filter (where title ~* '^feat')::int as feats, count(*) filter (where title ~* '^fix')::int as fixes, max(at) as last from tied group by key),
     held as (select f.key, count(*)::int as items, count(*) filter (where i.class not in ('done', 'parked'))::int as open from items i cross join lateral unnest(${LABELLED}) as f(key) where i.org_id = $1 and i.workspace_id = any($2::text[]) group by f.key)
     select key, coalesce(feats, 0) as feats, coalesce(fixes, 0) as fixes, coalesce(items, 0) as items, coalesce(open, 0) as open, last from changed full join held using (key) where key not in ('', '${NO_FEATURE}') order by key`,
    [p.orgId, spaces, DAYS],
  );
  const loose = await ctx.dbRead.query<Change & { all: number }>(
    `select c.repository, c.sha, c.at, c.title, c.work, count(*) over ()::int as all from repository_commits c
      where c.org_id = $1 and c.workspace_id = any($2::text[]) and c.at > now() - make_interval(days => $3) and ${CHANGE_SQL} and c.features = '{}'
        and not exists (select 1 from items i where i.org_id = c.org_id and i.key = any(c.work) and (coalesce(i.labels ->> 'feature', '') <> '' or coalesce(i.labels ->> 'domain', '') <> ''))
      order by c.at desc limit $4`,
    [p.orgId, spaces, DAYS, UNPLACED],
  );
  const n = (x: number, one: string): string => `${x} ${one}${x === 1 ? '' : one === 'fix' ? 'es' : 's'}`;
  return thing(FEATURES, [
    '# Features',
    '',
    `What changed each feature in the last ${DAYS} days, in the spaces you open. Read one's whole trail at features/<key>. A write here ties commits to what they changed (guide#what-work-needs-an-item).`,
    '',
    ...rows.map((r) => `- features/${r.key}: ${n(r.feats, 'addition')}, ${n(r.fixes, 'fix')}${r.last ? `, last ${dayOf(r.last)}` : ''}; ${n(r.items, 'item')}, ${r.open} open`),
    '',
    `## Changes no feature or item places (${loose[0]?.all ?? 0})`,
    '',
    ...loose.map(changeLine),
    ...((loose[0]?.all ?? 0) > UNPLACED ? [`- and ${loose[0]!.all - UNPLACED} older`] : []),
    '',
  ].join('\n'));
}

export async function featureThing(ctx: AppContext, p: Principal, key: string): Promise<{ address: string; version: string; text: string }> {
  const spaces = await spacesOf(ctx, p);
  const items = await ctx.dbRead.query<{ key: string; title: string; state: string; slug: string; since: Date }>(
    `select i.key, i.title, i.state, w.slug, i.state_since as since from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.workspace_id = any($2::text[]) and $3 = any(${LABELLED}) order by (i.class = 'done'), i.state_since desc`,
    [p.orgId, spaces, key],
  );
  const changes = await ctx.dbRead.query<Change & { all: number }>(
    `select c.repository, c.sha, c.at, c.title, c.work, count(*) over ()::int as all from repository_commits c
      where c.org_id = $1 and c.workspace_id = any($2::text[]) and ($3 = any(c.features) or c.work && $4::text[]) order by c.at desc limit $5`,
    [p.orgId, spaces, key, items.map((i) => i.key), CHANGES],
  );
  const facts = await factsOf(ctx, p, [key]);
  const f = facts.features.get(key);
  if (!f && !items.length && !changes.length) throw new HttpError(404, `no feature ${key} that you can read; vantage_read ${FEATURES} lists them`);
  return thing(`${FEATURES}/${key}`, [
    `# ${f?.title ?? key}`,
    '',
    [f?.domain?.title, f?.status && FEATURE_STATUS_WORDS[f.status], f?.since && `since ${f.since}`, f?.href].filter(Boolean).join(' · '),
    '',
    `## Items (${items.length})`,
    '',
    ...items.map((i) => `- [${i.key} (${i.title})](${ctx.config.PUBLIC_URL}${itemHref(i.slug, i.key)}): ${i.state}, ${dayOf(i.since)}`),
    '',
    `## Changes (${changes[0]?.all ?? 0})`,
    '',
    ...changes.map(changeLine),
    ...((changes[0]?.all ?? 0) > CHANGES ? [`- and ${changes[0]!.all - CHANGES} older`] : []),
    '',
  ].join('\n'));
}

const TiesSchema = z.object({ commits: z.record(z.string(), z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1).max(20)])) }).strict();
const HOW = 'It is `commits:`, then a line for each commit, as `github.com/acme/shop@1a2b3c4d5: cart`, the feature by its id in the repository\'s own list or its whole key, a list of them, or none where no feature fits';

/** Ties the commits a write names, over any tie they had. Whoever writes in the space that reads the repository may. */
export async function writeTies(ctx: AppContext, p: Principal, text: string): Promise<ChangeResult> {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (err) {
    throw badRequest(`the ties are not YAML: ${(err as Error).message}. ${HOW}`);
  }
  const r = TiesSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the ties do not read. ${HOW}`);
  const asked = Object.entries(r.data.commits).map(([at, said]) => {
    const cut = at.lastIndexOf('@');
    const repository = at.slice(0, cut);
    const sha = at.slice(cut + 1).toLowerCase();
    if (!REPOSITORY.test(repository) || !/^[0-9a-f]{7,64}$/.test(sha)) throw badRequest(`${at} names no commit. ${HOW}`);
    return { at, repository, sha, words: (typeof said === 'string' ? said.split(',') : said).map((w) => w.trim()).filter(Boolean) };
  });
  if (!asked.length || asked.length > TIES_MAX) throw badRequest(`one write ties 1 to ${TIES_MAX} commits; this names ${asked.length}`);
  const rows = await ctx.db.query<{ at: string; repository: string; sha: string; workspace_id: string }>(
    // A commit its session made is tied before it lands; the landing keeps the tie.
    `select x.at, c.repository, c.sha, c.workspace_id from jsonb_to_recordset($2::jsonb) as x(at text, repository text, sha text) join repository_commits c on c.org_id = $1 and c.repository = x.repository and c.sha like x.sha || '%'
     union select x.at, r.repository, r.sha, w.id from jsonb_to_recordset($2::jsonb) as x(at text, repository text, sha text) join run_commits r on r.org_id = $1 and r.repository = x.repository and r.sha like x.sha || '%' join workspaces w on w.org_id = r.org_id and w.slug = r.space
      where not exists (select 1 from repository_commits c where c.org_id = $1 and c.repository = r.repository and c.sha = r.sha)`,
    [p.orgId, JSON.stringify(asked)],
  );
  const places = await allPlaces(ctx, p.orgId);
  if (!places) throw badRequest('this hub reads no catalog, or it did not answer, so no feature can be named now');
  const wrong: string[] = [];
  const roles = new Map<string, boolean>();
  for (const w of new Set(rows.map((x) => x.workspace_id))) roles.set(w, (await workspaceRole(ctx.db, p, w)) === 'author');
  const ties = asked.flatMap((a) => {
    const found = rows.filter((x) => x.at === a.at);
    if (found.length !== 1) return (wrong.push(`${a.at} is ${found.length ? 'more than one commit' : 'no commit this hub has read'}`), []);
    if (!roles.get(found[0]!.workspace_id)) throw forbidden(`${a.at} is tied by an author of the space that reads ${a.repository}`);
    const features = a.words.map((w) => ({ w, key: placeNamed(w, a.repository, places) }));
    for (const f of features) if (!f.key) wrong.push(`${a.at}: its repository lists no one feature ${f.w}`);
    return [{ repository: found[0]!.repository, sha: found[0]!.sha, features: [...new Set(features.flatMap((f) => f.key ?? []))] }];
  });
  // Whole or not at all, so a list sent again says the same.
  if (wrong.length) throw badRequest(`nothing was tied: ${wrong.slice(0, 20).join('; ')}${wrong.length > 20 ? `; and ${wrong.length - 20} more` : ''}. ${HOW}`);
  await setTies(ctx, p.orgId, ties);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'features.tied', surface: p.surface, target: FEATURES, details: { commits: ties.length } });
  return { address: FEATURES, status: 'saved', message: `tied ${ties.length} commit${ties.length === 1 ? '' : 's'}` };
}
