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
import { setRead, specPages, type PartSpec, type SetPage, type SetRead } from './scope-set.ts';
import { dayOf } from '../day.ts';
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

interface RiskFields {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly labels: Record<string, LabelValue>;
  readonly threatens: string[] | null;
}

/** Open risks (open, mitigating, or accepted), the most exposed first. */
export const RISKS: PartSpec<RiskRow> = {
  part: 'risk',
  cond: () => "k.root = 'risk' and i.class in ('not-started', 'in-progress')",
  order: [
    { sql: "((i.labels ->> 'likelihood')::numeric * (i.labels ->> 'impact')::numeric)", kind: 'num', desc: true, nulls: 'last' },
    { sql: "i.labels ->> 'trigger'", kind: 'text' },
    { sql: 'i.key', kind: 'text' },
  ],
  select: "i.key, i.title, i.state, i.labels, (select array_agg(t.key order by t.key) from item_links l join items t on t.id = l.target where l.item_id = i.id and l.rel = 'threatens') as threatens",
  row: (r) => {
    const x = r as unknown as RiskFields;
    const e = exposureOf(x.labels);
    return { key: x.key, title: x.title, state: x.state, ...(e !== undefined ? { exposure: e } : {}), ...(typeof x.labels['trigger'] === 'string' ? { trigger: x.labels['trigger'] } : {}), threatens: x.threatens ?? [] };
  },
};

/** Requests nobody triaged, the oldest first. */
export const REQUESTS: PartSpec<RequestRow> = {
  part: 'request',
  cond: () => "k.root = 'request' and i.class = 'not-started'",
  order: [{ sql: 'i.created_at', kind: 'time' }, { sql: 'i.key', kind: 'text' }],
  select: 'i.key, i.title, i.state, i.created_at',
  row: (x) => ({ key: String(x['key']), title: String(x['title']), state: String(x['state']), asked: new Date(x['created_at'] as string).toISOString().slice(0, 10) }),
};

/** A scope's open risks (open, mitigating, or accepted), the most exposed first. */
export async function openRisks(ctx: AppContext, p: Principal, scope: string, limit = 20, own = false): Promise<SetPage<RiskRow>> {
  return (await openRisksIn(ctx, await setRead(ctx, p, [scope], own), limit)).get(scope)!;
}

/** Each scope's open risks, as `openRisks` reads one. */
export function openRisksIn(ctx: AppContext, r: SetRead, limit = 20): Promise<Map<string, SetPage<RiskRow>>> {
  return specPages(ctx.dbRead, r, RISKS, Math.min(Math.max(1, limit), PAGE), dayOf());
}

/** A scope's requests nobody triaged yet, the oldest first; one with a question open on its asker stays where it was (VAN-3137). */
export async function untriagedRequests(ctx: AppContext, p: Principal, scope: string, limit = 20, own = false): Promise<SetPage<RequestRow>> {
  return (await untriagedRequestsIn(ctx, await setRead(ctx, p, [scope], own), limit)).get(scope)!;
}

/** Each scope's requests nobody triaged yet, as `untriagedRequests` reads one. */
export function untriagedRequestsIn(ctx: AppContext, r: SetRead, limit = 20): Promise<Map<string, SetPage<RequestRow>>> {
  return specPages(ctx.dbRead, r, REQUESTS, Math.min(Math.max(1, limit), PAGE), dayOf());
}
