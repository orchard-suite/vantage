/**
 * What a checkpoint reads (VAN-3161): the checkpoints of a person's
 * review year, the events one round keeps on its items, the task that
 * asks its person for it, who may read a round, and whose hand may keep
 * one. Apart from the write, so a read never pulls the verbs in.
 */
import { realUserId, type Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { KeptEvent } from './goal-checkpoint.ts';
import { goalSettings, type Checkpoint } from './goal-settings.ts';
import { kindById } from './kinds.ts';
import { reviewKind } from './my-goals.ts';
import type { ItemState, LabelValue } from './state.ts';

/** The checkpoints of a person's review year: those of the kind that leads it, else of the goal's own kind. */
export async function checkpointsFor(db: Db, orgId: string, personId: string, year: number, own: Parameters<typeof goalSettings>[0]): Promise<readonly Checkpoint[]> {
  const lead = await reviewKind(db, orgId, personId, year);
  const kind = lead ? await kindById(db, lead) : undefined;
  return goalSettings(kind?.definition ?? own).checkpoints;
}

/** The `checkpoint` events of one person's round on each of some items, oldest first. */
export async function roundEvents(db: Db, itemIds: readonly string[], personId: string, checkpoint: string, occurrence: string): Promise<Map<string, KeptEvent[]>> {
  const out = new Map<string, KeptEvent[]>();
  if (!itemIds.length) return out;
  const rows = await db.query<{ item_id: string; position: string; at: Date; fields: Record<string, string> | null; draft: boolean | null; sent: boolean | null }>(
    `select item_id, position, at, data -> 'fields' as fields, (data ->> 'draft')::boolean as draft, (data ->> 'sent')::boolean as sent from item_events
      where item_id = any($1::text[]) and type = 'checkpoint' and data ->> 'userId' = $2 and data ->> 'checkpoint' = $3 and data ->> 'occurrence' = $4 order by position`,
    [[...itemIds], personId, checkpoint, occurrence],
  );
  for (const r of rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), { at: new Date(r.at).toISOString(), position: Number(r.position), fields: r.fields ?? {}, ...(r.draft ? { draft: true as const } : {}), ...(r.sent ? { sent: true as const } : {}) }]);
  return out;
}

/** Whether a reader is a person or their manager: the only two who read that person's checkpoints. An admin who views as the person is neither. */
export async function readsCheckpoints(db: Db, p: Principal, personId: string): Promise<'own' | 'manager' | undefined> {
  const me = realUserId(p);
  if (me === personId) return 'own';
  return (await maybe(db, 'select 1 from person_managers where org_id = $1 and user_id = $2 and manager_id = $3', [p.orgId, personId, me])) ? 'manager' : undefined;
}

/** Whose hand a caller keeps a checkpoint with: the owner's own, an agent the owner asked, or a job's draft. */
export type Keeper = 'own' | 'asked' | 'draft';

/** Whose hand a caller keeps an item's checkpoint with, or why they may not. */
export function keeperOf(p: Principal, item: Pick<ItemState, 'key' | 'owner'>): { readonly hand: Keeper } | { readonly refused: string } {
  if (!item.owner) return { refused: `${item.key} has no owner, and a checkpoint is its owner's review; give it one first` };
  if (item.owner.kind !== 'user') return { refused: `${item.key} is owned by a team, and a checkpoint is one person's review; it is kept on the goals a person owns` };
  if (p.connector || p.mirror || p.module || p.importing || p.viewAs) return { refused: `only ${item.key}'s owner, an agent they asked, or a job that drafts for them keeps its checkpoint` };
  if (p.background || p.token?.kind === 'automation') return { hand: 'draft' };
  if (item.owner.id !== p.userId) return { refused: `only ${item.key}'s owner keeps its checkpoint; their manager reads the pack and changes nothing` };
  return { hand: p.agent ? 'asked' : 'own' };
}

/** The labels that make a task a checkpoint's ask: the checkpoint's id, and the round it asks for. */
export function askLabels(labels: Readonly<Record<string, LabelValue>>): { readonly checkpoint: string; readonly round: string } | undefined {
  const checkpoint = labels['checkpoint'];
  const round = labels['round'];
  return typeof checkpoint === 'string' && (typeof round === 'string' || typeof round === 'number') ? { checkpoint, round: String(round) } : undefined;
}

/** The page of a person's pack for a round, at their own workspace. */
export const packHref = (workspace: string, checkpoint: string, round: string): string => `/w/${encodeURIComponent(workspace)}/goals/pack/${encodeURIComponent(checkpoint)}?round=${encodeURIComponent(round)}`;

/** The task that asks a person for a round of a checkpoint. */
export interface Ask {
  readonly id: string;
  readonly key: string;
  readonly state: string;
  readonly class: ItemState['class'];
  /** The workspace that holds it: the person's own. */
  readonly workspace: string;
  /** Its person discarded it: it is not filed again, and no page shows it. */
  readonly gone: boolean;
}

const TASK_ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'task'";

/** The task that asks a person for a round of a checkpoint, a discarded one too; with no round, their open ask of that checkpoint for any round. */
export async function askOf(db: Db, orgId: string, personId: string, checkpoint: string, round?: string): Promise<Ask | undefined> {
  return maybe<Ask>(
    db,
    `select i.id, i.key, i.state, i.class, w.slug as workspace, i.discarded is not null as gone
       from item_rows i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.owner_kind = 'user' and i.owner_id = $2 and ${TASK_ROOT} and i.labels ->> 'checkpoint' = $3
        and ${round === undefined ? "i.discarded is null and i.class not in ('done', 'parked')" : "i.labels ->> 'round' = $4"}
      order by (i.discarded is not null), i.number limit 1`,
    [orgId, personId, checkpoint, ...(round === undefined ? [] : [round])],
  );
}
