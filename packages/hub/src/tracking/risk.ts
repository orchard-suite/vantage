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
import { pagesIn, setRead, type SetPage, type SetRead } from './scope-set.ts';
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
const ROOT = "k.root";

/** Each scope's items of kinds whose chain ends at `root`, in classes `classes`, that the caller may see: a page of each, and its total. */
function pagesOf<T extends object>(ctx: AppContext, r: SetRead, root: 'risk' | 'request', classes: readonly string[], order: string, select: string, limit: number): Promise<Map<string, SetPage<T>>> {
  return pagesIn<T>(ctx.dbRead, r, { part: root, cond: `${ROOT} = $${r.next} and i.class = any($${r.next + 1}::text[])`, extra: [root, [...classes]], order, select, limit: Math.min(Math.max(1, limit), PAGE) });
}

interface RiskFields {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly labels: Record<string, LabelValue>;
  readonly threatens: string[] | null;
}

/** A scope's open risks (open, mitigating, or accepted), the most exposed first. */
export async function openRisks(ctx: AppContext, p: Principal, scope: string, limit = 20, own = false): Promise<SetPage<RiskRow>> {
  return (await openRisksIn(ctx, await setRead(ctx, p, [scope], own), limit)).get(scope)!;
}

/** Each scope's open risks, as `openRisks` reads one. */
export async function openRisksIn(ctx: AppContext, r: SetRead, limit = 20): Promise<Map<string, SetPage<RiskRow>>> {
  const exposure = "((i.labels ->> 'likelihood')::numeric * (i.labels ->> 'impact')::numeric)";
  const pages = await pagesOf<RiskFields>(
    ctx,
    r,
    'risk',
    ['not-started', 'in-progress'],
    `${exposure} desc nulls last, i.labels ->> 'trigger' nulls last, i.key`,
    "i.key, i.title, i.state, i.labels, (select array_agg(t.key order by t.key) from item_links l join items t on t.id = l.target where l.item_id = i.id and l.rel = 'threatens') as threatens",
    limit,
  );
  const rowOf = (x: RiskFields): RiskRow => {
    const e = exposureOf(x.labels);
    return { key: x.key, title: x.title, state: x.state, ...(e !== undefined ? { exposure: e } : {}), ...(typeof x.labels['trigger'] === 'string' ? { trigger: x.labels['trigger'] } : {}), threatens: x.threatens ?? [] };
  };
  return new Map([...pages].map(([s, pg]) => [s, { total: pg.total, rows: pg.rows.map(rowOf) }]));
}

/** A scope's requests nobody triaged yet, the oldest first; one with a question open on its asker stays where it was (VAN-3137). */
export async function untriagedRequests(ctx: AppContext, p: Principal, scope: string, limit = 20, own = false): Promise<SetPage<RequestRow>> {
  return (await untriagedRequestsIn(ctx, await setRead(ctx, p, [scope], own), limit)).get(scope)!;
}

/** Each scope's requests nobody triaged yet, as `untriagedRequests` reads one. */
export async function untriagedRequestsIn(ctx: AppContext, r: SetRead, limit = 20): Promise<Map<string, SetPage<RequestRow>>> {
  const pages = await pagesOf<{ key: string; title: string; state: string; created_at: Date }>(ctx, r, 'request', ['not-started'], 'i.created_at, i.key', 'i.key, i.title, i.state, i.created_at', limit);
  return new Map([...pages].map(([s, pg]) => [s, { total: pg.total, rows: pg.rows.map((x) => ({ key: x.key, title: x.title, state: x.state, asked: new Date(x.created_at).toISOString().slice(0, 10) })) }]));
}
