/**
 * What a write's answer adds once it landed: a goal whose measure reads a
 * source takes its value from it at once (VAN-3085), and the labels its kind guides say what it set and,
 * on a new item, what it left unset, and a size it set, what that size took before.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { listAddress } from '../text/address.ts';
import type { KindDef } from './kinds.ts';
import { usualSizes, usualText } from './sizes.ts';
import { labelsAnswer, tagsAnswer } from './label-guide.ts';
import { spaceTags } from './tags.ts';
import { measureNow } from './measure.ts';
import type { LabelValue } from './state.ts';
import type { WriteAnswer } from './write.ts';

interface Landed {
  readonly id: string;
  readonly workspace_id: string;
  readonly kind_id: string;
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
  const s = await maybe<Landed>(ctx.db, 'select i.id, i.workspace_id, i.kind_id, i.labels, i.scope, i.owner_kind, i.owner_id, i.tags, k.definition, k.address from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = $2', [p.orgId, a.key]);
  if (!s) return a;
  const measured = measures && (await measureNow(ctx, { id: s.id, workspaceId: s.workspace_id, labels: s.labels })).length > 0;
  // A new item speaks of every guided label; a change, of the ones it named, as they now stand.
  const named = made ? s.labels : Object.fromEntries(Object.keys(labels ?? {}).map((k) => [k, s.labels[k] ?? null]));
  const guide = p.mirror ? '' : `${labelsAnswer(listAddress(s.address), s.definition.labels, named, made)}${made ? tagsAnswer(listAddress(s.address), await spaceTags(ctx.db, s.workspace_id), s.tags) : ''}`;
  // A size just picked is answered with what it took before, while the pick is easy to mend (VAN-3174).
  const size = named['size'];
  const took = p.mirror || typeof size !== 'string' ? '' : usualText(size, await usualSizes(ctx, p, { id: s.kind_id, definition: s.definition }));
  return { ...a, line: `${a.line}${took ? `; ${took}` : ''}${measured ? '; measured from its source' : ''}${guide}` };
}
