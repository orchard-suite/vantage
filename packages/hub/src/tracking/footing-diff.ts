/**
 * What moved under an approved item, as text beside text (VAN-3111): each
 * record and each item above it whose words changed since the approval,
 * from the version the approval pinned to the version it has now. Two
 * items can pin one record at different versions, so the diff is the
 * item's own. A box keeps only a hash of its words, and a standard's
 * edition names its changed lines, so neither has a diff here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { present, veiled } from '../decisions/read.ts';
import { placedById } from '../decisions/repo.ts';
import type { Decision } from '../decisions/types.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { recordText } from '../text/record-text.ts';
import type { Footing } from './footing.ts';

/** The most characters one diff shows; a longer one names the read for the whole. */
export const DIFF_MAX = 4_000;

function clipped(diff: string, whole: string): string {
  if (diff.length <= DIFF_MAX) return diff;
  const cut = diff.lastIndexOf('\n', DIFF_MAX);
  return `${diff.slice(0, cut > 0 ? cut : DIFF_MAX)}\n... cut at ${DIFF_MAX} characters; vantage_read ${whole} for the text it has now`;
}

/** Without the patch's own header lines, which name no file. */
const body = (diff: string): string => diff.split('\n').filter((l) => !/^(={3,}|-{3} |\+{3} |Index: )/.test(l)).join('\n').trim();

async function recordDiff(ctx: AppContext, p: Principal, id: string, pinned: string | null): Promise<string | undefined> {
  const current = await maybe<{ substance: string | null }>(ctx.db, 'select substance from decisions where id = $1', [id]);
  if (!current || current.substance === pinned) return undefined;
  const row = await placedById(ctx.db, p.orgId, id);
  if (!row) return undefined;
  const [now] = await present(ctx, p, [row]);
  if (!now) return undefined;
  const then = await maybe<{ snapshot: Decision }>(ctx.db, 'select snapshot from decision_revisions where decision_id = $1 and substance = $2 order by created_at desc, id desc limit 1', [id, pinned]);
  const [was] = then ? await veiled(ctx.db, p, [then.snapshot]) : [];
  if (!was) return `${now.ref}: the text it was approved against was kept before revisions named their version; read ${now.ref}#history for what changed`;
  return `${now.ref}, from the version approved to now:\n${clipped(body(unifiedDiff('approved', recordText(was), 'now', recordText(now))), now.ref)}`;
}

async function itemDiff(ctx: AppContext, id: string, pinned: string | null): Promise<string | undefined> {
  const now = await maybe<{ key: string; body_id: string | null }>(ctx.db, 'select key, body_id from item_rows where id = $1', [id]);
  if (!now || now.body_id === pinned) return undefined;
  const text = async (bodyId: string | null): Promise<string> => (bodyId ? ((await maybe<{ text: string }>(ctx.db, 'select text from item_bodies where id = $1', [bodyId]))?.text ?? '') : '');
  return `${now.key}, from the text approved to now:\n${clipped(body(unifiedDiff('approved', await text(pinned), 'now', await text(now.body_id))), now.key)}`;
}

/** The diff of each pinned record and item that changed, for the ones in `open`, the workspaces the reader may open. */
export async function footingDiffs(ctx: AppContext, p: Principal, footing: Footing, open: ReadonlySet<string>): Promise<string[]> {
  const inOpen = async (sql: string, id: string): Promise<boolean> => !!(await maybe(ctx.db, sql, [id, [...open]]));
  const out: string[] = [];
  for (const r of footing.records) {
    if (!(await inOpen('select 1 as x from decisions d join decision_registries g on g.id = d.registry_id where d.id = $1 and g.workspace_id = any($2::text[])', r.id))) continue;
    const d = await recordDiff(ctx, p, r.id, r.v);
    if (d) out.push(d);
  }
  for (const i of footing.items) {
    if (!(await inOpen('select 1 as x from item_rows where id = $1 and workspace_id = any($2::text[])', i.id))) continue;
    const d = await itemDiff(ctx, i.id, i.v);
    if (d) out.push(d);
  }
  return out;
}
