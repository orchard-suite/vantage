/**
 * Risks and requests (VAN-3029). A risk's exposure is its likelihood times
 * its impact, worked out and never typed. A request is a program's front
 * door: the space's members and the filers it names file one (VAN-2027). The program read sorts a
 * scope's open risks by exposure and lists the requests nobody triaged;
 * both answer here, a page at a time, as the caller may see them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { reachOf, visibleWhere } from './access.ts';
import { scopeSql } from './owner.ts';
import type { LabelValue } from './state.ts';

export function isRisk(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'risk';
}

export function isRequest(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'request';
}

/** A risk's exposure, likelihood times impact (1 to 25); undefined until both are set. */
export function exposureOf(labels: Readonly<Record<string, LabelValue>>): number | undefined {
  const l = labels['likelihood'];
  const i = labels['impact'];
  return typeof l === 'number' && typeof i === 'number' ? l * i : undefined;
}

/** An exposure in words, for a card and a row. */
export const exposureText = (labels: Readonly<Record<string, LabelValue>>): string | undefined => {
  const e = exposureOf(labels);
  return e === undefined ? undefined : `${e} (likelihood ${labels['likelihood']} × impact ${labels['impact']})`;
};

export interface RiskRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  /** Undefined until its likelihood and impact are both set; such a risk sorts last. */
  readonly exposure?: number;
  readonly trigger?: string;
  /** The keys of what it threatens. */
  readonly threatens: readonly string[];
}

export interface RequestRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly asked: string;
}

const PAGE = 50;
const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base')";

/** The items in a scope (and the scopes under it) of kinds whose chain ends at `root`, that the caller may see, in classes `classes`. */
async function inScope<T extends object>(ctx: AppContext, p: Principal, root: string, scope: string, classes: readonly string[], order: string, select: string, limit: number, extra = 'true'): Promise<{ rows: T[]; total: number }> {
  const vis = visibleWhere(await reachOf(ctx, p), 5);
  const where = `i.org_id = $1 and ${ROOT} = $2 and i.class = any($3::text[]) and ${scopeSql(1, 4)} and ${vis.sql} and ${extra}`;
  const params = [p.orgId, root, [...classes], scope, ...vis.params];
  const total = Number((await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${where}`, params))[0]?.n ?? 0);
  const rows = await ctx.dbRead.query<T>(`select ${select} from items i join item_kinds k on k.id = i.kind_id where ${where} order by ${order} limit ${Math.min(Math.max(1, limit), PAGE)}`, params);
  return { rows, total };
}

/** A scope's open risks (open, mitigating, or accepted), the most exposed first. */
export async function openRisks(ctx: AppContext, p: Principal, scope: string, limit = 20): Promise<{ rows: RiskRow[]; total: number }> {
  const exposure = "((i.labels ->> 'likelihood')::numeric * (i.labels ->> 'impact')::numeric)";
  const r = await inScope<{ key: string; title: string; state: string; labels: Record<string, LabelValue>; threatens: string[] | null }>(
    ctx,
    p,
    'risk',
    scope,
    ['not-started', 'in-progress'],
    `${exposure} desc nulls last, i.labels ->> 'trigger' nulls last, i.key`,
    "i.key, i.title, i.state, i.labels, (select array_agg(t.key order by t.key) from item_links l join items t on t.id = l.target where l.item_id = i.id and l.rel = 'threatens') as threatens",
    limit,
  );
  return {
    total: r.total,
    rows: r.rows.map((x) => {
      const e = exposureOf(x.labels);
      return { key: x.key, title: x.title, state: x.state, ...(e !== undefined ? { exposure: e } : {}), ...(typeof x.labels['trigger'] === 'string' ? { trigger: x.labels['trigger'] } : {}), threatens: x.threatens ?? [] };
    }),
  };
}

/** A scope's requests nobody triaged yet (new, or waiting on the asker), the oldest first. */
export async function untriagedRequests(ctx: AppContext, p: Principal, scope: string, limit = 20): Promise<{ rows: RequestRow[]; total: number }> {
  // A request that waits on its asker is parked, beside one declined or a duplicate; only the waiting one is untriaged.
  const untriaged = "exists (select 1 from jsonb_array_elements(k.definition -> 'states') st where st ->> 'id' = i.state and (i.class = 'not-started' or coalesce((st ->> 'waits')::boolean, false)))";
  const r = await inScope<{ key: string; title: string; state: string; created_at: Date }>(ctx, p, 'request', scope, ['not-started', 'parked'], 'i.created_at, i.key', 'i.key, i.title, i.state, i.created_at', limit, untriaged);
  return { total: r.total, rows: r.rows.map((x) => ({ key: x.key, title: x.title, state: x.state, asked: new Date(x.created_at).toISOString().slice(0, 10) })) };
}
