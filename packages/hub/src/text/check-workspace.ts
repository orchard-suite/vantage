/**
 * Every document of a workspace checked in one call (VANW-912): each one
 * the caller may open, as its outline lists them, checked whole as a save
 * would check it, without drawing. The answer names each document that
 * fails and its errors; one that runs past its time or its size stops at a
 * document and names the call that checks on from there.
 */
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { checkDocument, describeFinding } from '../documents/check.ts';
import { documentsBySlug, versionsById } from '../documents/repo.ts';
import { documentLines } from './outline.ts';
import { workspaceAt } from './workspace-at.ts';

/** How long one call checks before it answers with where to go on. */
const CHECK_MS = 20_000;
/** How many documents are checked at once. */
const AT_ONCE = 4;

/** Checks a workspace's documents from the nth, counted from 1; the text answer, and whether any failed. */
export async function checkWorkspace(ctx: AppContext, p: Principal, slug: string, from = 1): Promise<{ readonly text: string; readonly failed: boolean }> {
  const ws = await workspaceAt(ctx, p, slug, 'viewer');
  const lines = await documentLines(ctx, p, ws.id);
  const docs = await documentsBySlug(ctx.db, ws.id, lines.map((l) => l.slug));
  const heads = await versionsById(ctx.db, [...docs.values()].flatMap((d) => (d.head_version_id ? [d.head_version_id] : [])));
  const started = Date.now();
  const failing: string[] = [];
  let used = 0;
  let next = Math.max(1, from) - 1;
  let checked = 0;
  const one = async (i: number): Promise<void> => {
    const doc = docs.get(lines[i]!.slug);
    const head = doc?.head_version_id ? heads.get(doc.head_version_id) : undefined;
    if (!doc || !head) return;
    const out = await checkDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, attachments: head.attachments, self: doc.slug }, { yaml: head.yaml, imports: head.imports });
    checked++;
    if (!out.errors.length) return;
    const text = [`${ws.slug}/${doc.slug}: ${out.errors.length} error${out.errors.length === 1 ? '' : 's'}`, ...out.errors.slice(0, 8).map((f) => `  ${describeFinding(f)}`), ...(out.errors.length > 8 ? [`  and ${out.errors.length - 8} more (vantage_validate ${ws.slug}/${doc.slug})`] : [])].join('\n');
    used += text.length + 1;
    failing.push(text);
  };
  while (next < lines.length && Date.now() - started < CHECK_MS && used < BUDGET.readChars - 2000) {
    const batch = Array.from({ length: Math.min(AT_ONCE, lines.length - next) }, (_, k) => next + k);
    await Promise.all(batch.map(one));
    next += batch.length;
  }
  ctx.log.info('workspace.checked', { workspaceId: ws.id, from, to: next, checked, failing: failing.length, ms: Date.now() - started });
  const span = `documents ${from} to ${next} of ${lines.length}`;
  const head = failing.length ? `${ws.slug}: ${span} checked; ${failing.length} fail` : `${ws.slug}: ${span} checked; none fails`;
  const more = next < lines.length ? [`more: vantage_validate ${ws.slug}#documents:${next + 1}`] : [];
  return { text: [head, ...failing, ...more].join('\n'), failed: failing.length > 0 };
}
