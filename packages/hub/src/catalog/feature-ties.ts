/**
 * Ties a change to the feature it changed (VAN-3201). A commit names a
 * feature by its id in the repository's own list, or by its whole key; the
 * catalog's list completes it, so what the hub keeps is always a key the
 * catalog knows. A name it cannot place is said, never guessed. A tie a
 * commit already has stands, and so does one its session gave it before it
 * landed: a past commit is tied by a write to
 * `features`, and a later read of the commit does not undo it.
 */
import type { Changes } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { allPlaces, lastPart } from './features.ts';

/** What a change says when no feature fits it. */
export const NO_FEATURE = 'none';

/** The features a repository declares, by its name as host/owner/name: a feature's key holds the owner and name after the forge. */
export function featuresIn(repository: string, keys: readonly string[]): string[] {
  const path = `/${repository.slice(repository.indexOf('/') + 1).toLowerCase()}/`;
  return keys.filter((k) => k.toLowerCase().includes(path));
}

/** The whole key a word names in a repository: a key as it stands, an id only one of its features has, or `none`. */
export function placeNamed(word: string, repository: string, places: { readonly features: readonly string[]; readonly domains: readonly string[] }): string | undefined {
  if (word.toLowerCase() === NO_FEATURE) return NO_FEATURE;
  if (places.features.includes(word) || places.domains.includes(word)) return word;
  const own = featuresIn(repository, places.features).filter((k) => lastPart(k) === word || k.endsWith(`/${word}`));
  return own.length === 1 ? own[0] : undefined;
}

/** Ties the commits of a batch that name a feature and have no tie yet; answers a warning for each name no feature has. */
export async function tieCommits(ctx: AppContext, orgId: string, changes: readonly Changes[]): Promise<string[]> {
  const landed = changes.flatMap((c) => (c.counted ? c.commits.map((k) => ({ repository: c.repository, sha: k.sha, features: k.features ?? [] })) : []));
  if (!landed.length) return [];
  // What the session that made a commit said before it landed counts as the commit's own word, ahead of its line.
  const told = await ctx.db.query<{ repository: string; sha: string; features: string[] }>("select repository, sha, features from run_commits where org_id = $1 and sha = any($2::text[]) and repository is not null and features <> '{}'", [orgId, landed.map((c) => c.sha)]);
  const said = new Map(told.map((r) => [`${r.repository}@${r.sha}`, r.features]));
  const named = landed.map((c) => ({ ...c, features: said.get(`${c.repository}@${c.sha}`) ?? c.features })).filter((c) => c.features.length);
  if (!named.length) return [];
  const open = await ctx.db.query<{ repository: string; sha: string }>(
    "select c.repository, c.sha from repository_commits c join jsonb_to_recordset($2::jsonb) as x(repository text, sha text) on x.repository = c.repository and x.sha = c.sha where c.org_id = $1 and c.features = '{}'",
    [orgId, JSON.stringify(named)],
  );
  if (!open.length) return [];
  const places = await allPlaces(ctx, orgId);
  if (!places) return [];
  const warnings: string[] = [];
  const ties: { repository: string; sha: string; features: string[] }[] = [];
  for (const o of open) {
    const c = named.find((n) => n.repository === o.repository && n.sha === o.sha)!;
    const found = c.features.map((w) => ({ w, key: placeNamed(w, c.repository, places) }));
    for (const f of found) if (!f.key) warnings.push(`commit ${c.repository}@${c.sha.slice(0, 8)} names the feature ${f.w}, which its repository does not list`);
    const keys = [...new Set(found.flatMap((f) => f.key ?? []))];
    if (keys.length) ties.push({ ...o, features: keys });
  }
  await setTies(ctx, orgId, ties);
  return warnings;
}

/** Writes each commit's ties, on the landed commit and on the one its session reported, whichever is there. */
export async function setTies(ctx: Pick<AppContext, 'db'>, orgId: string, ties: readonly { readonly repository: string; readonly sha: string; readonly features: readonly string[] }[]): Promise<void> {
  if (!ties.length) return;
  for (const table of ['repository_commits', 'run_commits'])
    await ctx.db.query(`update ${table} c set features = x.features from jsonb_to_recordset($2::jsonb) as x(repository text, sha text, features text[]) where c.org_id = $1 and c.repository = x.repository and c.sha = x.sha`, [orgId, JSON.stringify(ties)]);
}
