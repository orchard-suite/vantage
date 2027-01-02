/**
 * What a list row says an item is, and what it is already part of
 * (VAN-3211): its type in a word, whether it is an epic, the plan it sits
 * in and its place there, and whether someone or an agent is on it now.
 * A list draws the type and one flag on the row, and the Plan menu reads
 * the same facts to ask about an epic or a planned item before it writes
 * anything, so nothing it sends is refused.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { kindWords, typeWord } from './kind-words.ts';
import { reachOf, visibleWhere } from './access.ts';
import { jobOf } from './kinds.ts';
import { RUN_GONE_SQL } from './liveness.ts';
import type { BaseKind } from '@vantage/model';
import { startedOn } from './started.ts';
import type { Started } from '../web/go-words.ts';

/** The tone a type chip takes: an epic, a user story, a feature, a bug, or anything else. */
export type TypeTone = 'epic' | 'story' | 'feature' | 'bug' | 'plain';

/** The plan an item sits in, as the reader may see it, and its place there. */
export interface FactPlan {
  readonly key: string;
  readonly title: string;
  readonly state: 'draft' | 'running';
  /** Its place in the plan's order, from 1, and how many items the plan holds. */
  readonly place: number;
  readonly of: number;
}

export interface RowFact {
  readonly type: { readonly text: string; readonly tone: TypeTone };
  /** It holds parts and is part of nothing, so a plan takes its parts in its place. */
  readonly epic?: {
    /** Its open parts the reader may see that sit in no plan, which the Plan menu adds for it. */
    readonly free: readonly string[];
    /** Its open parts already in a plan, which stay where they are. */
    readonly planned: number;
    readonly open: number;
    readonly all: number;
  };
  readonly plan?: FactPlan;
  /** Who is on it now: an agent's live claim, or a person's. */
  readonly busy?: 'agent' | 'person';
  /** Who started it and whose move it is (VAN-3211), while it is open. */
  readonly started?: Started;
  /** A kind a plan never holds: a plan, or what is not work (a request, a goal). Its word, for the menu's line. */
  readonly never?: string;
}

/** The tone of each word a chip reads, so two types a person reads as one word are one color. */
const TONES: Readonly<Record<string, TypeTone>> = { feature: 'feature', 'user story': 'story', bug: 'bug', defect: 'bug' };

/** Whether an item is an epic: it holds parts, it is part of nothing its reader sees, and it is no goal. */
export const isEpic = (r: { readonly partsTotal: number; readonly chain: readonly unknown[] }, root: string | null): boolean => r.partsTotal > 0 && !r.chain.length && root !== 'goal';

/** The chip a type label reads as: the label in a capital word; else the job's word for a kind that is not work (a request, a goal), and Work for work. */
export function typeOf(label: unknown, kindName: string, root: string | null, epic: boolean): RowFact['type'] {
  if (epic) return { text: 'Epic', tone: 'epic' };
  const t = typeof label === 'string' ? label.trim() : '';
  if (t) {
    const text = typeWord(t);
    return { text, tone: TONES[text.toLowerCase()] ?? 'plain' };
  }
  const job = root ? jobOf({ root: root as BaseKind }) : undefined;
  if (job) return { text: kindWords(kindName, job).one, tone: 'plain' };
  const other = root && (NOT_WORK as readonly string[]).includes(root);
  return { text: other ? root.charAt(0).toUpperCase() + root.slice(1).replace(/-/g, ' ') : 'Work', tone: 'plain' };
}

/** Each row's facts, by its key: one read for the rows, one for the plans and parts the reader may see. */
export async function rowFacts(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, RowFact>> {
  const out = new Map<string, RowFact>();
  if (!keys.length) return out;
  const [started, rows] = await Promise.all([startedOn(ctx, p, keys), ctx.dbRead.query<{ key: string; id: string; root: string | null; kind_name: string; type: string | null; mirrored: boolean; epic: boolean; plan_id: string | null; place: number | null; of: number | null; claim_agent: boolean | null; claimed: boolean; holders: boolean; open: boolean; working: boolean }>(
    `select i.key, i.id, k.root, k.name as kind_name, i.labels ->> 'type' as type,
            exists (select 1 from workspace_mirrors wm where wm.workspace_id = i.workspace_id) as mirrored,
            (i.parent_id is null and exists (select 1 from items c where c.parent_id = i.id)) as epic,
            i.plan_id,
            case when i.plan_id is not null then (select count(*)::int from items x where x.plan_id = i.plan_id and (x.plan_rank, x.key) <= (i.plan_rank collate "C", i.key)) end as place,
            case when i.plan_id is not null then (select count(*)::int from items x where x.plan_id = i.plan_id) end as of,
            i.claim_agent is not null as claim_agent,
            (i.claim_until > now() and i.claim_user is not null and not coalesce((select ${RUN_GONE_SQL} from runs r where r.org_id = i.org_id and r.id = i.claim_run), false)) as claimed,
            jsonb_array_length(coalesce(i.holders, '[]'::jsonb)) > 0 as holders,
            i.class in ('not-started', 'in-progress') as open, i.class = 'in-progress' as working
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, [...keys]],
  )]);
  const epics = rows.filter((r) => r.epic).map((r) => r.id);
  const plans = [...new Set(rows.flatMap((r) => (r.plan_id ? [r.plan_id] : [])))];
  // The plans and the parts are read as the reader may see them: a plan they may not open is no plan to them.
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const seen =
    epics.length || plans.length
      ? await ctx.dbRead.query<{ id: string; key: string; title: string; class: string; parent_id: string | null; plan_id: string | null }>(
          `select i.id, i.key, i.title, i.class, i.parent_id, i.plan_id from items i
            where i.org_id = $1 and (i.id = any($2::text[]) or i.parent_id = any($3::text[])) and ${vis.sql} order by i.key`,
          [p.orgId, plans, epics, ...vis.params],
        )
      : [];
  const planById = new Map(seen.filter((s) => plans.includes(s.id)).map((s) => [s.id, s] as const));
  for (const r of rows) {
    const parts = r.epic ? seen.filter((s) => s.parent_id === r.id) : [];
    const open = parts.filter((s) => s.class === 'not-started' || s.class === 'in-progress');
    const pl = r.plan_id ? planById.get(r.plan_id) : undefined;
    const never = r.root === 'plan' || (NOT_WORK as readonly string[]).includes(r.root ?? '') ? typeOf(null, r.kind_name, r.root, false).text : undefined;
    const busy = !r.open ? undefined : r.claimed ? (r.claim_agent ? 'agent' : 'person') : r.holders && r.working ? 'person' : undefined;
    out.set(r.key, {
      // An item mirrored from a tracker says the type its tracker gave it, whether or not it holds parts.
      type: typeOf(r.type, r.kind_name, r.root, r.epic && !(r.mirrored && r.type)),
      ...(r.epic ? { epic: { free: open.filter((s) => !s.plan_id).map((s) => s.key), planned: open.filter((s) => s.plan_id).length, open: open.length, all: parts.length } } : {}),
      ...(pl && (pl.class === 'not-started' || pl.class === 'in-progress') ? { plan: { key: pl.key, title: pl.title, state: pl.class === 'in-progress' ? ('running' as const) : ('draft' as const), place: r.place ?? 0, of: r.of ?? 0 } } : {}),
      ...(busy ? { busy } : {}),
      ...(started.has(r.key) ? { started: started.get(r.key)! } : {}),
      ...(never && !r.epic ? { never } : {}),
    });
  }
  return out;
}
