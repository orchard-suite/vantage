/** Whose each box on the shared host is, and what it is for: a person's chat, their builder on an item, or a job. Never what was said in it. */
import type { Room } from '@vantage/host/contract';
import type { Db } from '../../db/db.ts';
import { servedBy } from '../../proving/org.ts';
import { sproutSettings } from '../settings.ts';

export type BoxKind = 'chat' | 'builder' | 'job';

/** SQL for what a conversation `c` is for. */
export const KIND_SQL = "case when c.job_run is not null then 'job' when c.works = 'start' then 'builder' else 'chat' end";

export async function kindsOf(db: Db, orgId: string, conversations: readonly string[]): Promise<ReadonlyMap<string, BoxKind>> {
  if (!conversations.length) return new Map();
  const rows = await db.query<{ id: string; kind: BoxKind }>(`select c.id, ${KIND_SQL} as kind from sprout_conversation_rows c where c.id = any($2::text[]) and ${servedBy('c.org_id', '$1')}`, [orgId, conversations]);
  return new Map(rows.map((r) => [r.id, r.kind]));
}

export interface BoxOwner {
  readonly kind: BoxKind;
  readonly who: string;
  /** The builder's item. */
  readonly item?: { readonly key: string; readonly title: string; readonly workspaceId: string; readonly slug: string };
  /** The job, by its template's title. */
  readonly job?: string;
}

/** Who each conversation is for. A builder's item comes with the space it is in: the caller shows it only to someone who may open that space. */
export async function ownersOf(db: Db, orgId: string, conversations: readonly string[]): Promise<ReadonlyMap<string, BoxOwner>> {
  if (!conversations.length) return new Map();
  const rows = await db.query<{ id: string; kind: BoxKind; who: string; key: string | null; title: string | null; ws: string | null; slug: string | null; job: string | null }>(
    `select c.id, ${KIND_SQL} as kind, coalesce(u.display_name, u.email, 'Someone who left') as who, i.key, i.title, i.workspace_id as ws, w.slug, coalesce(nullif(coalesce(t.facts, t.approved_facts) ->> 'title', ''), n.template) as job
       from sprout_conversation_rows c join users u on u.id = c.user_id
       left join items i on i.id = c.item_id and c.works = 'start' left join workspaces w on w.id = i.workspace_id
       left join job_fires f on f.org_id = c.org_id and f.run = c.job_run left join job_installs n on n.id = f.install_id
       left join agent_templates t on t.org_id = $1 and t.name = n.template
      where c.id = any($2::text[]) and ${servedBy('c.org_id', '$1')}`,
    [orgId, conversations],
  );
  return new Map(rows.map((r) => [r.id, { kind: r.kind, who: r.who, ...(r.key && r.ws && r.slug ? { item: { key: r.key, title: r.title ?? '', workspaceId: r.ws, slug: r.slug } } : {}), ...(r.job ? { job: r.job } : {}) }]));
}

/** Who may take a warm box of a shape. */
export type ShapeKinds = (mark: string | undefined) => ReadonlySet<BoxKind>;
const BUILDER: ReadonlySet<BoxKind> = new Set(['builder']);

/**
 * Reads each shape's kinds from the agents that make it: the one chats run
 * on, or none, is a chat's, and any other is what conversations on it were
 * for in the last month. A shape nothing ran on yet is a builder's: that is
 * what an agent beside the chat's own is for.
 */
export async function shapeKinds(db: Db, orgId: string, room: Pick<Room, 'shapes'>): Promise<ShapeKinds> {
  const [{ hostTemplate = '' }, rows] = await Promise.all([
    sproutSettings(db, orgId),
    db.query<{ template: string; kinds: BoxKind[] }>(
      `select c.template, array_agg(distinct ${KIND_SQL}) as kinds from sprout_conversation_rows c where c.org_id = $1 and c.template = any($2::text[]) and c.created_at > now() - interval '30 days' group by 1`,
      [orgId, room.shapes.flatMap((s) => s.agents)],
    ),
  ]);
  const ran = new Map(rows.map((r) => [r.template, r.kinds]));
  const by = new Map<string, ReadonlySet<BoxKind>>(room.shapes.map((s) => [s.mark, new Set(s.agents.flatMap((a): BoxKind[] => (a === '' || a === hostTemplate ? ['chat'] : (ran.get(a) ?? ['builder']))))]));
  return (mark) => by.get(mark ?? '') ?? BUILDER;
}
