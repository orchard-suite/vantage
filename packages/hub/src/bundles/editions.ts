/**
 * A bundle's editions (VAN-3049): a frozen copy for an audience that needs
 * one, the way styles publish editions (VAN-3034). An edition names each
 * document the bundle holds at the version its readers read then, the last
 * passed one (VAN-2012), so it never carries a version the guard held.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, notFound } from '../http.ts';
import { passedVersion } from '../access/guard.ts';
import { documentsIn } from './contents.ts';
import type { BundleRow } from './repo.ts';
import { notifyBundle } from './notify.ts';

export interface Edition {
  readonly edition: number;
  /** Document id to version id. */
  readonly versions: Readonly<Record<string, string>>;
  readonly note: string;
  readonly published_at: Date;
}

/** Freezes what the bundle holds now as its next edition, and tells those who follow it. */
export async function publishEdition(ctx: AppContext, p: Principal, b: BundleRow, note: string): Promise<{ edition: number; documents: number }> {
  const versions: Record<string, string> = {};
  for (const d of await documentsIn(ctx.db, b.id)) {
    if (!d.head_version_id) continue;
    const passed = await passedVersion(ctx.db, d.id, d.head_version_id);
    if (passed) versions[d.id] = passed;
  }
  if (!Object.keys(versions).length) throw badRequest(`${b.slug} holds no document yet, so an edition would be empty`);
  const edition = await ctx.db.transaction(async (tx) => {
    const n = (await tx.query<{ n: number }>('select coalesce(max(edition), 0)::int + 1 as n from bundle_editions where bundle_id = $1', [b.id]))[0]!.n;
    await tx.query('insert into bundle_editions (bundle_id, edition, versions, note, published_by) values ($1, $2, $3, $4, $5)', [b.id, n, JSON.stringify(versions), note, p.userId]);
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'bundle.edition', surface: p.surface, target: `bundle:${b.id}`, details: { edition: n, documents: Object.keys(versions).length } });
    return n;
  });
  ctx.log.info('bundle.edition', { bundle: b.slug, edition, documents: Object.keys(versions).length });
  await notifyBundle(ctx, b, { to: 'followers', title: `${b.name}: edition ${edition}`, text: note || `Edition ${edition} is out.`, once: `bundle-edition:${b.id}:${edition}` });
  return { edition, documents: Object.keys(versions).length };
}

export async function editionOf(ctx: AppContext, b: Pick<BundleRow, 'id' | 'slug'>, edition: number): Promise<Edition> {
  const row = (await ctx.db.query<Edition>('select edition, versions, note, published_at from bundle_editions where bundle_id = $1 and edition = $2', [b.id, edition]))[0];
  if (!row) throw notFound(`edition ${edition} of ${b.slug}`);
  return row;
}
