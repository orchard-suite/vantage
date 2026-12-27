/**
 * The repository a run of an item builds in (VAN-3211): what the hub names
 * to the run's host, which gives the run a worktree of its own there, so
 * two builders at once never share a folder. The hub keeps no list of its
 * own: it reads the repositories the organization's connectors read. An
 * item's `feature` label names its repository, since a feature's key
 * begins with the repository that declares it; with no feature, the one
 * repository its space reads is it. Where neither settles one, the hub
 * names none, and the run works as its agent's instructions say. A plan
 * its person has read again (VAN-3211) is read the same way: where most of
 * its open work is built.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { keysOf } from '../catalog/features.ts';
import { orgSources } from '../sources/repo.ts';

/** A name's parts after its first: a repository without its host, or a feature's key without its forge. */
const past = (name: string): string => name.split('/').slice(1).join('/');

/** The one repository the features name, among those read; else the one the item's space reads; else none. */
export function pickRepository(all: readonly string[], own: readonly string[], features: readonly string[]): string | undefined {
  const named = [...new Set(all.filter((r) => features.some((k) => `${past(k)}/`.startsWith(`${past(r)}/`))))];
  if (named.length === 1) return named[0];
  const mine = [...new Set(own)];
  return named.length === 0 && mine.length === 1 ? mine[0] : undefined;
}

/** What names an item's repository: its space, and the features its label holds. */
export interface Built {
  readonly workspaceId: string;
  readonly feature: unknown;
}

/** The repository each piece of work is built in: the one its features name, else the one its space reads. */
export async function repositoriesOf(ctx: Pick<AppContext, 'connectors'>, db: Db, orgId: string, items: readonly Built[]): Promise<(string | undefined)[]> {
  const read = (await orgSources(db, orgId)).flatMap((s) => {
    const kind = ctx.connectors.get(s.connector);
    const parsed = kind?.repositories && s.enabled && s.workspace_live ? kind.configSchema.safeParse(s.config) : undefined;
    return parsed?.success ? kind!.repositories!(parsed.data).map((repository) => ({ repository, workspace: s.workspace_id })) : [];
  });
  const all = read.map((r) => r.repository);
  return items.map((x) => pickRepository(all, read.filter((r) => r.workspace === x.workspaceId).map((r) => r.repository), keysOf(x.feature)));
}

/** The repository work on an item is built in. */
export const itemRepository = async (ctx: Pick<AppContext, 'connectors'>, db: Db, item: Built & { readonly orgId: string }): Promise<string | undefined> => (await repositoriesOf(ctx, db, item.orgId, [item]))[0];

/** The repository most of the work names, the first named of two that tie. */
export function mostNamed(repositories: readonly (string | undefined)[]): string | undefined {
  const count = new Map<string, number>();
  for (const r of repositories) if (r) count.set(r, (count.get(r) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The repository the conversation's host is named: a run's, or, for a plan read again, the one most of the plan's open work is built in. */
export async function runRepository(ctx: Pick<AppContext, 'connectors'>, db: Db, conversation: string): Promise<string | undefined> {
  const rows = await db.query<Built & { readonly orgId: string }>(
    `select i.org_id as "orgId", i.workspace_id as "workspaceId", i.labels ->> 'feature' as feature, '' as rank
       from sprout_conversations c join items i on i.id = c.item_id where c.id = $1 and c.works = 'start'
     union all
     select i.org_id, i.workspace_id, i.labels ->> 'feature', i.plan_rank collate "C"
       from sprout_conversations c join items i on i.plan_id = c.item_id where c.id = $1 and c.works = 'refresh' and i.class not in ('done', 'parked')
     order by rank`,
    [conversation],
  );
  return rows.length ? mostNamed(await repositoriesOf(ctx, db, rows[0]!.orgId, rows)) : undefined;
}
