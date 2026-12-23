/**
 * The repository a run of an item builds in (VAN-3211): what the hub names
 * to the run's host, which gives the run a worktree of its own there, so
 * two builders at once never share a folder. The hub keeps no list of its
 * own: it reads the repositories the organization's connectors read. An
 * item's `feature` label names its repository, since a feature's key
 * begins with the repository that declares it; with no feature, the one
 * repository its space reads is it. Where neither settles one, the hub
 * names none, and the run works as its agent's instructions say.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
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

/** The repository work on an item is built in: the one its features name, else the one its space reads. */
export async function itemRepository(ctx: Pick<AppContext, 'connectors'>, db: Db, item: { readonly orgId: string; readonly workspaceId: string; readonly feature: unknown }): Promise<string | undefined> {
  const read = (await orgSources(db, item.orgId)).flatMap((s) => {
    const kind = ctx.connectors.get(s.connector);
    const parsed = kind?.repositories && s.enabled && s.workspace_live ? kind.configSchema.safeParse(s.config) : undefined;
    return parsed?.success ? kind!.repositories!(parsed.data).map((repository) => ({ repository, own: s.workspace_id === item.workspaceId })) : [];
  });
  return pickRepository(read.map((r) => r.repository), read.filter((r) => r.own).map((r) => r.repository), keysOf(item.feature));
}

/** The repository the conversation's host is named, when it is a run of an item (Start on its page, or an order's start). */
export async function runRepository(ctx: Pick<AppContext, 'connectors'>, db: Db, conversation: string): Promise<string | undefined> {
  const item = await maybe<{ orgId: string; workspaceId: string; feature: string | null }>(
    db,
    `select i.org_id as "orgId", i.workspace_id as "workspaceId", i.labels ->> 'feature' as feature from sprout_conversations c join items i on i.id = c.item_id where c.id = $1 and c.works = 'start'`,
    [conversation],
  );
  return item ? itemRepository(ctx, db, item) : undefined;
}
