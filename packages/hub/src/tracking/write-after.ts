/**
 * What a write's answer adds once it landed: a goal whose measure reads a
 * source takes its value from it at once (VAN-3085), a new order says
 * so when nothing can wake a conversation with its news (ORC-1021,
 * ORC-1025, ORC-1027), and the labels its kind guides say what it set and,
 * on a new item, what it left unset.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { listAddress } from '../text/address.ts';
import type { KindDef } from './kinds.ts';
import { labelsAnswer, tagsAnswer } from './label-guide.ts';
import { spaceTags } from './tags.ts';
import { measureNow } from './measure.ts';
import { fromOf, isOrder, MACHINE } from './order.ts';
import { standingFor } from './standing-run.ts';
import type { LabelValue } from './state.ts';
import { unwakeable } from './wake-outcome.ts';
import type { Seat } from './wake-shape.ts';
import type { WriteAnswer } from './write.ts';

interface Landed {
  readonly id: string;
  readonly workspace_id: string;
  readonly labels: Record<string, LabelValue>;
  readonly scope: string | null;
  readonly owner_kind: string | null;
  readonly owner_id: string | null;
  readonly definition: KindDef;
  readonly address: string;
  readonly tags: string[];
}

/** The answer a write gives once it landed, with what the item it wrote adds. */
export async function afterWrite(ctx: AppContext, p: Principal, a: WriteAnswer, labels: Readonly<Record<string, unknown>> | undefined, made: boolean): Promise<WriteAnswer> {
  const measures = !!labels && ('reads' in labels || 'measure' in labels);
  const labeled = !!labels && Object.keys(labels).length > 0;
  if (a.status !== 'done' || !(measures || made || labeled)) return a;
  const s = await maybe<Landed>(ctx.db, 'select i.id, i.workspace_id, i.labels, i.scope, i.owner_kind, i.owner_id, i.tags, k.definition, k.address from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = $2', [p.orgId, a.key]);
  if (!s) return a;
  const measured = measures && (await measureNow(ctx, { id: s.id, workspaceId: s.workspace_id, labels: s.labels })).length > 0;
  const unwoken = made && isOrder(s.definition) ? await nothingWakes(ctx, p, s) : undefined;
  // A new item speaks of every guided label; a change, of the ones it named, as they now stand.
  const named = made ? s.labels : Object.fromEntries(Object.keys(labels ?? {}).map((k) => [k, s.labels[k] ?? null]));
  const guide = p.mirror ? '' : `${labelsAnswer(listAddress(s.address), s.definition.labels, named, made)}${made ? tagsAnswer(listAddress(s.address), await spaceTags(ctx.db, s.workspace_id), s.tags) : ''}`;
  return { ...a, line: `${a.line}${measured ? '; measured from its source' : ''}${unwoken ? `; ${unwoken}` : ''}${guide}` };
}

/** Why no conversation hears a new order's news, or none when one does: a session on a machine with no listener, or none named. */
async function nothingWakes(ctx: AppContext, p: Principal, s: Landed): Promise<string | undefined> {
  const from = fromOf(s.labels['from']);
  if (from && 'conversation' in from) return undefined;
  const seat = typeof s.labels['seat'] === 'string' && s.labels['seat'].trim() ? s.labels['seat'].trim() : MACHINE;
  if (!from && seat !== MACHINE) return undefined;
  const standing = !from && s.owner_kind === 'user' && s.owner_id ? await standingFor(ctx.db, p.orgId, s.owner_id, s.scope) : undefined;
  const run = from?.run ?? standing?.run;
  if (!run) return `nothing wakes a conversation with its news: no session wrote it, and no conversation stands for ${s.scope ?? 'its program'}`;
  const r = await maybe<{ user_id: string | null; seat: Seat | null }>(ctx.db, 'select user_id, seat from runs where org_id = $1 and id = $2', [p.orgId, run]);
  const why = r?.user_id ? await unwakeable(ctx.db, p.orgId, r.user_id, r.seat ?? undefined) : 'its session acts for no person';
  return why ? `nothing wakes the conversation that ${from ? 'wrote it' : 'stands for its program'} with its news: ${why}` : undefined;
}
