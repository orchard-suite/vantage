/**
 * What a bundle tells its people (VAN-3049), through notify: its stewards
 * hear who asks to read it and why its public site did not ship, and
 * those who follow it hear when members are
 * added, change, or an edition is out. A follower hears only while the
 * audience still names them, and a change only to what they read: a
 * version the guard holds (VAN-2012) tells no one until it is passed.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { enqueue, type JobRow } from '../worker/jobs.ts';
import { notifyPerson, type NotificationKind } from '../notify/notify.ts';
import { passedVersion } from '../access/guard.ts';
import { bundlesHolding } from './contents.ts';
import type { BundleRow } from './repo.ts';

export interface BundleNotice {
  readonly to: 'stewards' | 'followers';
  readonly title: string;
  readonly text: string;
  /** Told once per person for this key. */
  readonly once?: string;
  /** What kind of notice it is, when not the one its people hear by default: an ask for stewards, a change for followers. */
  readonly kind?: NotificationKind;
}

const link = (ctx: AppContext, slug: string): string => new URL(`/bundles/${encodeURIComponent(slug)}`, ctx.config.PUBLIC_URL).toString();

export async function notifyBundle(ctx: AppContext, b: Pick<BundleRow, 'id' | 'org_id' | 'slug' | 'stewards'>, n: BundleNotice): Promise<number> {
  const people = n.to === 'stewards' ? await stewardsOf(ctx.db, b) : await followersOf(ctx.db, b.id);
  for (const userId of people) {
    await notifyPerson(ctx, {
      orgId: b.org_id,
      workspaceId: null,
      userId,
      kind: n.kind ?? (n.to === 'stewards' ? 'bundle-ask' : 'bundle'),
      title: n.title,
      body: n.text,
      link: link(ctx, b.slug),
      bundle: b.slug,
      ...(n.once ? { once: n.once } : {}),
    });
  }
  ctx.log.info('bundle.notify', { bundle: b.slug, to: n.to, people: people.length });
  return people.length;
}

async function stewardsOf(db: Db, b: Pick<BundleRow, 'stewards'>): Promise<string[]> {
  const users = b.stewards.filter((s) => s.kind === 'user').map((s) => s.id);
  const teams = b.stewards.filter((s) => s.kind === 'team').map((s) => s.id);
  const rows = await db.query<{ id: string }>('select distinct user_id as id from team_members where team_id = any($1::text[])', [teams]);
  return [...new Set([...users, ...rows.map((r) => r.id)])];
}

/** Who follows a bundle and still reads it. */
async function followersOf(db: Db, bundleId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select bp.user_id as id from bundle_people bp
      where bp.bundle_id = $1 and bp.kind = 'subscribed'
        and $1 in (select id from bundles_of(bp.user_id, coalesce((select array_agg(team_id) from team_members where user_id = bp.user_id), '{}')))`,
    [bundleId],
  );
  return rows.map((r) => r.id);
}

/** A change to a document waits a little, so a burst of saves tells its followers once. */
const SETTLE_MS = 10 * 60_000;

/** Queues the notice for a saved document, when a bundle could hold it; cheap to call on every save. */
export async function queueBundleNotices(db: Db, doc: { readonly id: string; readonly org_id: string; readonly workspace_id: string }): Promise<void> {
  const any = await db.query<{ x: number }>("select 1 as x from bundle_members where workspace_id = $1 limit 1", [doc.workspace_id]);
  if (!any.length) return;
  await enqueue(db, { orgId: doc.org_id, kind: 'bundle-notices', payload: { documentId: doc.id }, runAt: new Date(Date.now() + SETTLE_MS), dedupeKey: `bundle-notices:${doc.id}` });
}

/** The job: tells each bundle's followers that a document they read changed, once per version they read. */
export async function runBundleNotices(ctx: AppContext, job: Pick<JobRow, 'payload'>): Promise<void> {
  const documentId = String(job.payload['documentId']);
  const doc = (await ctx.db.query<{ name: string; slug: string; head_version_id: string | null }>('select name, slug, head_version_id from documents where id = $1', [documentId]))[0];
  if (!doc?.head_version_id) return;
  const read = await passedVersion(ctx.db, documentId, doc.head_version_id);
  if (read !== doc.head_version_id) {
    ctx.log.info('bundle.notify.held', { documentId });
    return;
  }
  for (const b of await bundlesHolding(ctx.db, documentId)) {
    const row = (await ctx.db.query<BundleRow>('select * from bundles where id = $1', [b.id]))[0];
    if (row) await notifyBundle(ctx, row, { to: 'followers', title: `${b.name}: ${doc.name} changed`, text: `${doc.name} has a new version.`, once: `bundle-change:${b.id}:${read}` });
  }
}
