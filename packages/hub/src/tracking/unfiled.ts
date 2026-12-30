/**
 * Work that owes an item, or the name of the feature it changed (VAN-3201).
 * Every new feature has an item: the agent that builds it files it, in the
 * conversation where its person said why. A space's rule may ask one of
 * every change; where it does not, a fix only names its feature. The rule
 * is the space's policy (`work`), taken from the layer above where it sets
 * none.
 *
 * Two doors read one judge. A session's stop asks once for each commit the
 * session made, while its reasons are still in front of it, and never
 * wakes one that closed. A repository's check asks before a branch merges,
 * and refuses a change that owes an item where every change needs one.
 */
import { namedKeys } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { Policies } from '../decisions/policy.ts';
import type { WorkRule } from '../decisions/policy-schema.ts';
import { maybe } from '../db/db.ts';
import { allPlaces } from '../catalog/features.ts';
import { featuresIn } from '../catalog/feature-ties.ts';
import { itemsByKey } from './keys.ts';
import { jobKindOf } from './kinds.ts';

/** A commit as it is judged: its first line, whether it names an item the hub has, and whether it names a feature. */
export interface Judged {
  readonly title: string;
  readonly item: boolean;
  readonly feature: boolean;
}

/** The words of a commit that brings others in, or that a release tool writes: it is no work of its own. */
const NO_WORK = /^(Merge |chore(\([^)]*\))?: release )/;

/** What a commit still owes under a space's rule: an item, the feature it fixed, or nothing. */
export function owes(rule: WorkRule, c: Judged): 'item' | 'feature' | undefined {
  if (NO_WORK.test(c.title) || c.item) return undefined;
  if (rule === 'all' || /^feat(\([^)]*\))?!?:/i.test(c.title)) return 'item';
  return /^fix(\([^)]*\))?!?:/i.test(c.title) && !c.feature ? 'feature' : undefined;
}

export const ruleOf = async (ctx: AppContext, orgId: string, workspaceId: string): Promise<WorkRule> => (await new Policies(ctx.dbRead, orgId).effective(workspaceId)).work;

/** The commits of a branch that name no item, where its space's rule asks one of each: what a repository's check reads before it merges. */
export async function unfiledIn(ctx: AppContext, orgId: string, workspaceId: string, commits: readonly { readonly sha: string; readonly message: string }[]): Promise<{ readonly rule: WorkRule; readonly unfiled: { readonly sha: string; readonly title: string }[] }> {
  const rule = await ruleOf(ctx, orgId, workspaceId);
  if (rule !== 'all') return { rule, unfiled: [] };
  const read = commits.map((c) => ({ sha: c.sha, title: c.message.split('\n')[0]!, work: namedKeys({ message: c.message }).work }));
  const found = await itemsByKey(ctx.dbRead, orgId, [...new Set(read.flatMap((c) => c.work))]);
  return { rule, unfiled: read.filter((c) => owes(rule, { title: c.title, item: c.work.some((k) => found.has(k)), feature: false }) === 'item').map(({ sha, title }) => ({ sha, title })) };
}

interface Row {
  readonly sha: string;
  readonly title: string;
  readonly work: string[];
  readonly features: string[];
  readonly repository: string;
  readonly space: string;
}

/** What to say to a session whose commits owe an item or a feature; each commit is asked about once. A run working by itself files no work, so it is asked only for the feature. */
export async function fileThese(ctx: AppContext, p: Principal, run: string): Promise<string | undefined> {
  const row = await maybe<{ alone: boolean }>(ctx.dbRead, 'select (handout is not null or background is not null) as alone from runs where org_id = $1 and id = $2 and user_id = $3', [p.orgId, run, p.userId]);
  if (!row) return undefined;
  const rows = await ctx.db.query<Row>('update run_commits set asked_at = now() where org_id = $1 and run_id = $2 and asked_at is null and title is not null and repository is not null and space is not null returning sha, title, work, features, repository, space', [p.orgId, run]);
  if (!rows.length) return undefined;
  const spaces = new Map((await accessibleWorkspaces(ctx.dbRead, p)).filter((w) => w.role === 'author').map((w) => [w.slug, w]));
  const found = await itemsByKey(ctx.dbRead, p.orgId, [...new Set(rows.flatMap((r) => r.work))]);
  const places = await allPlaces(ctx, p.orgId);
  const unplaced = new Set(
    (await ctx.dbRead.query<{ id: string }>("select id from items where id = any($1::text[]) and coalesce(labels ->> 'feature', '') = '' and coalesce(labels ->> 'domain', '') = ''", [[...new Set(found.values())]])).map((i) => i.id),
  );
  const items: (Row & { readonly at: AccessibleWorkspace })[] = [];
  const fixes: Row[] = [];
  const bare = new Map<string, Row>();
  const rules = new Map<string, WorkRule>();
  for (const r of rows) {
    const at = spaces.get(r.space);
    if (!at) continue;
    if (!rules.has(r.space)) rules.set(r.space, await ruleOf(ctx, p.orgId, at.id));
    const lists = places ? featuresIn(r.repository, places.features).length > 0 : false;
    const owed = owes(rules.get(r.space)!, { title: r.title, item: r.work.some((k) => found.has(k)), feature: r.features.length > 0 });
    if (owed === 'item' && !row.alone) items.push({ ...r, at });
    // A repository that lists no features has none to name.
    else if (owed === 'feature' && lists) fixes.push(r);
    else if (lists && /^feat/i.test(r.title)) for (const k of r.work) if (unplaced.has(found.get(k) ?? '')) bare.set(k, r);
  }
  if (!items.length && !fixes.length && !bare.size) return undefined;
  const kinds = new Map<string, string>();
  for (const { space, at } of items) if (!kinds.has(space)) kinds.set(space, (await jobKindOf(ctx.dbRead, p.orgId, { id: at.id }, 'work-item'))?.address ?? `${space}/work`);
  return reasonOf(items.map((x) => ({ ...x, kind: kinds.get(x.space)! })), fixes, [...bare].map(([key, r]) => ({ key, repository: r.repository })));
}

const line = (c: Pick<Row, 'repository' | 'sha' | 'title'>): string => `- ${c.repository}@${c.sha.slice(0, 9)}: ${c.title}`;

/** The hook's words: what owes an item, what owes a feature, and the one call that answers each. */
export function reasonOf(items: readonly (Row & { readonly kind: string })[], fixes: readonly Row[], bare: readonly { readonly key: string; readonly repository: string }[]): string {
  const first = items[0];
  return [
    ...(first
      ? [
          'These commits are new work with no item (guide#what-work-needs-an-item):',
          ...items.map(line),
          `File one item for the whole piece of work, not one a commit, with a vantage_write to ${[...new Set(items.map((x) => x.kind))].join(' or ')} (guide#writing-an-item): what it does, why your person wanted it in their own words, what you chose and what you turned down, and the feature or domain it changes. Then link the commits as proof: {"actions": [{"item": "<KEY>", "link": {"rel": "proof", "target": "commit:${first.repository}@${first.sha}"}}]}. Where a commit belongs to an item that is there, link it to that one.`,
        ]
      : []),
    ...(fixes.length
      ? [
          'These fixes name no feature:',
          ...fixes.map(line),
          `Say which each one fixed, in one vantage_write to features, by the feature's id in its repository's orrery.yaml, or none where none fits:\ncommits:\n${fixes.map((c) => `  ${c.repository}@${c.sha}: <feature>`).join('\n')}\nNext time a Feature: line in the commit says it.`,
        ]
      : []),
    ...(bare.length ? [`${bare.map((b) => b.key).join(', ')} ${bare.length === 1 ? 'names' : 'name'} no feature and no domain. Set the item's feature label, by its key, or its domain where no feature fits yet.`] : []),
    'This is yours alone: never ask your person about it, and do not mention it in your reply. It is asked once.',
  ].join('\n');
}
