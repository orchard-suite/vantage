/**
 * A page's save holds the docs contracts it serves (VAN-3110). A diagram
 * holds no page, so its contract (VAN-3012) counts the pages of other
 * documents that walk its pictures or name its boxes. A save of one of
 * those pages can break it: the page drops the only mention of a box, or
 * types a fact a box carries. So the save reads each contract it touches
 * before and after, and saves nothing when it would add a failure. A
 * contract that already failed never blocks a save that leaves it no
 * worse.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { checkDocument } from './check.ts';
import { versionById, type DocumentRow } from './repo.ts';
import { HttpError } from '../http.ts';

/** The findings a docs contract makes errors. */
const CONTRACT_CODES = new Set(['doc-copied-fact', 'doc-section-unnamed', 'doc-box-unmentioned', 'docs-page-missing', 'evidence-missing', 'evidence-unknown-target']);
const CONTRACT = /^docs:/m;

/** The documents with a docs contract among those a document's pages name: the ones the index holds for it, and the ones its new text names. */
export async function contractHolders(tx: Db, scope: { workspaceId: string; documentId?: string | undefined; names: readonly string[] }): Promise<DocumentRow[]> {
  const rows = await tx.query<DocumentRow & { yaml: string }>(
    `select d.*, v.yaml from documents d join versions v on v.id = d.head_version_id
       where d.workspace_id = $1 and (d.slug = any($2) or d.id in (select target_id from links where source_id = $3 and source_kind = 'document' and rel in ('box', 'link', 'figure', 'beside')))`,
    [scope.workspaceId, [...scope.names], scope.documentId ?? null],
  );
  return rows.filter((r) => r.id !== scope.documentId && CONTRACT.test(r.yaml)).map(({ yaml: _, ...doc }) => doc);
}

/** What each holder's contract fails on now, as lines a writer reads. */
export async function contractFailures(ctx: AppContext, holders: readonly DocumentRow[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  for (const holder of holders) {
    const head = holder.head_version_id ? await versionById(ctx.db, holder.head_version_id) : undefined;
    if (!head) continue;
    const checked = await checkDocument(ctx, { orgId: holder.org_id, workspaceId: holder.workspace_id, attachments: head.attachments, self: holder.slug }, { yaml: head.yaml, imports: head.imports });
    out.set(holder.id, new Set(checked.errors.filter((e) => CONTRACT_CODES.has(e.code)).map((e) => `${e.code}: ${e.message}`)));
  }
  return out;
}

/** Refuses a save that adds a failure to a contract it serves. */
export function holdContracts(ctx: AppContext, holders: readonly DocumentRow[], before: ReadonlyMap<string, ReadonlySet<string>>, after: ReadonlyMap<string, ReadonlySet<string>>): void {
  const broken = holders.flatMap((h) => [...(after.get(h.id) ?? [])].filter((line) => !before.get(h.id)?.has(line)).map((line) => `- ${h.slug}: ${line}`));
  if (!broken.length) return;
  ctx.log.info('save.refused.contract', { holders: holders.map((h) => h.id), failures: broken.length });
  throw new HttpError(422, `nothing was saved: this would break the docs contract of a document these pages serve. Fix the page, or change that document's contract first:\n${broken.join('\n')}`, { contract: broken });
}
