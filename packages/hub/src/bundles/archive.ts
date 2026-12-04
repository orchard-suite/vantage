/**
 * A whole bundle as an archive (VAN-3049): a zip of every document it
 * holds that its reader reads, each as that reader reads it, at the
 * version its readers read now, or at an edition's. Each document sits
 * under `<workspace>/<document>/` the way a workspace export lays it out,
 * beside a `bundle.json` that names the bundle and what it carries.
 */
import { zipSync } from 'fflate';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { versionById } from '../documents/repo.ts';
import { readerNarrowing, shownDocumentById } from '../access/narrowing.ts';
import { passedVersion } from '../access/guard.ts';
import { exportDocumentInto } from '../transfer.ts';
import { documentsIn } from './contents.ts';
import { editionOf } from './editions.ts';
import type { BundleRow } from './repo.ts';

export interface BundleArchive {
  readonly zip: Uint8Array;
  readonly documents: number;
  readonly edition: number | null;
}

export async function archiveBundle(ctx: AppContext, p: Principal, b: BundleRow, edition?: number): Promise<BundleArchive> {
  const frozen = edition === undefined ? undefined : await editionOf(ctx, b, edition);
  const files: Record<string, Uint8Array> = {};
  const carried: { address: string; version: string }[] = [];
  const held = await documentsIn(ctx.db, b.id);
  const ids = frozen ? Object.keys(frozen.versions) : held.map((d) => d.id);
  for (const id of ids) {
    // A document taken out of the reader's reach since stays out, edition or not.
    const doc = await shownDocumentById(ctx.db, p, id);
    if (!doc?.head_version_id) continue;
    const versionId = frozen ? frozen.versions[id]! : await passedVersion(ctx.db, doc.id, doc.head_version_id);
    const version = versionId ? await versionById(ctx.db, versionId) : undefined;
    if (!version) continue;
    const ws = held.find((d) => d.id === id)?.workspace ?? (await ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [doc.workspace_id]))[0]?.slug ?? doc.workspace_id;
    await exportDocumentInto(ctx, files, `${ws}/${doc.slug}`, version, await readerNarrowing(ctx.db, p, doc));
    carried.push({ address: `${ws}/${doc.slug}`, version: version.id });
  }
  files['bundle.json'] = new TextEncoder().encode(JSON.stringify({ bundle: b.slug, name: b.name, description: b.description, edition: frozen?.edition ?? null, documents: carried }, null, 2));
  ctx.log.info('bundle.archive', { bundle: b.slug, edition: frozen?.edition ?? null, documents: carried.length });
  return { zip: zipSync(files, { level: 6 }), documents: carried.length, edition: frozen?.edition ?? null };
}
