/**
 * The facts of a status edition (VAN-3031), filled by the hub from proof
 * for one scope and every scope under it, between the last published
 * edition and now: what shipped and its proof, what started, what slipped
 * against its plan and its forecast, the milestones at risk, the risks
 * raised and realized, the decisions accepted, the asks that wait on
 * people, and what runs cost. Each fact has an id the words cite, the
 * same for the same thing, so a fact filled again keeps its id.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { kindById, type KindDef } from '../tracking/kinds.ts';
import { isWorked, readProof } from '../tracking/worked.ts';
import { proofText } from '../tracking/read.ts';
import { rollupOf, rollupText } from '../tracking/milestone.ts';
import { exposureOf } from '../tracking/risk.ts';
import { linkText } from '../tracking/links.ts';
import { clip } from '../tracking/notices.ts';
import { forecastOf } from '../forecast/plan.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import type { AppContext } from '../context.ts';
import type { LabelValue, LinkRel } from '../tracking/state.ts';
import { inService } from '../in-service.ts';

export const FACT_KINDS = ['shipped', 'started', 'slipped', 'forecast', 'milestone', 'risk', 'realized', 'decision', 'ask', 'spend'] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export interface Fact {
  /** `shipped:SW-12`, `decision:PAY-0012`, `spend:USD`: what the words cite. */
  readonly id: string;
  readonly kind: FactKind;
  readonly line: string;
  /** Where to read its proof. */
  readonly address: string;
}

const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base', '')";
const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
/** The scope and every scope under it, as SQL over `$1` (the organization) and `$2` (the scope). */
const UNDER = 'with recursive under(id) as (select id from scopes where org_id = $1 and id = $2 union select s.id from scopes s join under u on s.parent = u.id where s.org_id = $1) select id from under';
const IN_SCOPE = `coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) in (${UNDER}) and ${inService('i.workspace_id')}`;

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly kind_id: string;
  readonly labels: Record<string, LabelValue>;
  readonly at: Date | null;
}

const t = (s: string): string => clip(s, 120);

/** What a shipped item's proof says: its worked proof, or the proof its runs named. */
async function proofOf(db: Db, r: Row, def: KindDef | undefined): Promise<string> {
  if (def && isWorked(def)) {
    const links = await db.query<{ rel: LinkRel; target: string }>('select rel, target from item_links where item_id = $1', [r.id]);
    return proofText(await readProof(db, { id: r.id, links }));
  }
  const runs = await db.query<{ proof: string[] }>("select data -> 'run' -> 'proof' as proof from item_events where item_id = $1 and type = 'ran' order by position desc limit 5", [r.id]);
  const named = [...new Set(runs.flatMap((x) => x.proof ?? []))];
  return named.length ? named.slice(0, 4).join(', ') : 'no proof named';
}

/** Every fact of a scope from `since` (the last edition's fill, or null for the last 30 days) to `until`. */
export async function fillFacts(ctx: AppContext, orgId: string, scope: string, since: Date | null, until: Date): Promise<Fact[]> {
  const db = ctx.db;
  const from = since ?? new Date(until.getTime() - 30 * 86_400_000);
  const p = [orgId, scope, from, until];
  const doneIn = "(select max(e.at) from item_events e where e.item_id = i.id and e.type in ('created', 'moved') and e.data ->> 'class' = 'done' and e.at > $3 and e.at <= $4)";
  const out: Fact[] = [];
  const defs = new Map<string, KindDef | undefined>();
  const defOf = async (id: string): Promise<KindDef | undefined> => (defs.has(id) ? defs.get(id) : (defs.set(id, (await kindById(db, id))?.definition), defs.get(id)));

  const shipped = await db.query<Row>(`select * from (select i.id, i.key, i.title, i.kind_id, i.labels, ${doneIn} as at from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class = 'done' and ${ROOT} not in ('risk', 'request', 'proposal', 'insight', 'unknown', 'follow-up', 'task') and ${IN_SCOPE}) x where at is not null order by at, key`, p);
  for (const r of shipped) out.push({ id: `shipped:${r.key}`, kind: 'shipped', line: `${r.key} ${t(r.title)} shipped ${dayOf(r.at!)}; proof: ${await proofOf(db, r, await defOf(r.kind_id))}`, address: r.key });

  const started = await db.query<Row>(
    `select * from (select i.id, i.key, i.title, i.kind_id, i.labels, (select min(e.at) from item_events e where e.item_id = i.id and e.type in ('created', 'moved') and e.data ->> 'class' = 'in-progress') as at from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${WORK} and ${IN_SCOPE}) x where at > $3 and at <= $4 order by at, key`,
    p,
  );
  for (const r of started) out.push({ id: `started:${r.key}`, kind: 'started', line: `${r.key} ${t(r.title)} started ${dayOf(r.at!)}`, address: r.key });

  const today = dayOf(until);
  const fc = await forecastOf(db, orgId, until);
  const open = await db.query<Row & { moved: string | null }>(
    `select i.id, i.key, i.title, i.kind_id, i.labels, null::timestamptz as at, (select e.data -> 'labels' ->> 'end' from item_events e where e.item_id = i.id and e.type = 'changed' and e.data -> 'labels' ? 'end' and e.at > $3 and e.at <= $4 order by e.position desc limit 1) as moved
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class in ('not-started', 'in-progress') and ${WORK} and ${IN_SCOPE} order by i.key`,
    p,
  );
  for (const r of open) {
    const end = typeof r.labels['end'] === 'string' ? r.labels['end'] : undefined;
    const late = end !== undefined && end < today;
    if (late || r.moved) out.push({ id: `slipped:${r.key}`, kind: 'slipped', line: `${r.key} ${t(r.title)}${late ? ` ended ${end} by its plan and is not done` : ''}${r.moved ? `${late ? '; ' : ' '}its end moved to ${r.moved}` : ''}`, address: `${r.key}#history` });
    const f = fc.items[r.id];
    if (end && f && f.p85 > end) out.push({ id: `forecast:${r.key}`, kind: 'forecast', line: `${r.key} ${t(r.title)} ends ${end} by its plan; its forecast is 85% by ${f.p85}`, address: `${r.key}#forecast` });
  }

  const milestones = await db.query<Row>(`select i.id, i.key, i.title, i.kind_id, i.labels, null::timestamptz as at from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.class in ('not-started', 'in-progress') and ${ROOT} = 'milestone' and ${IN_SCOPE} order by i.key`, [orgId, scope]);
  for (const m of milestones) {
    const f = fc.milestones[m.id];
    const r = await rollupOf(db, m, f?.p50 && f.p85 ? { p50: f.p50, p85: f.p85 } : undefined);
    if (r.status === 'at risk') out.push({ id: `milestone:${m.key}`, kind: 'milestone', line: `${m.key} ${t(m.title)} is ${clip(rollupText(r), 240)}`, address: `${m.key}#forecast` });
  }

  const raised = await db.query<Row>(`select i.id, i.key, i.title, i.kind_id, i.labels, i.created_at as at from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${ROOT} = 'risk' and i.created_at > $3 and i.created_at <= $4 and ${IN_SCOPE} order by i.created_at, i.key`, p);
  for (const r of raised) {
    const e = exposureOf(r.labels);
    out.push({ id: `risk:${r.key}`, kind: 'risk', line: `${r.key} ${t(r.title)} raised ${dayOf(r.at!)}${e !== undefined ? `, exposure ${e}` : ''}`, address: r.key });
  }
  const realized = await db.query<Row & { became: string | null }>(
    `select * from (select i.id, i.key, i.title, i.kind_id, i.labels, (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'to' = 'realized' and e.at > $3 and e.at <= $4) as at, (select l.target from item_links l where l.item_id = i.id and l.rel = 'became' limit 1) as became
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${ROOT} = 'risk' and i.state = 'realized' and ${IN_SCOPE}) x where at is not null order by at, key`,
    p,
  );
  for (const r of realized) out.push({ id: `realized:${r.key}`, kind: 'realized', line: `${r.key} ${t(r.title)} was realized ${dayOf(r.at!)}${r.became ? `, and became ${await linkText(ctx, 'became', r.became)}` : ''}`, address: r.key });

  const decisions = await db.query<{ prefix: string; number: number; title: string; decided_on: string }>(
    `select g.prefix, d.number, d.title, d.decided_on from decisions d join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id
      where d.org_id = $1 and d.status = 'accepted' and w.disabled_at is null and w.scope in (${UNDER}) and d.decided_on > $3 and d.decided_on <= $4 order by d.decided_on, g.prefix, d.number`,
    [orgId, scope, dayOf(from), today],
  );
  for (const d of decisions) {
    const ref = `${d.prefix}-${String(d.number).padStart(4, '0')}`;
    out.push({ id: `decision:${ref}`, kind: 'decision', line: `${ref} ${t(d.title)}, accepted ${d.decided_on}`, address: ref });
  }

  const asks = await db.query<Row & { question: string | null; root: string }>(
    `select i.id, i.key, i.title, i.kind_id, i.labels, null::timestamptz as at, ${ROOT} as root, (select e.data ->> 'note' from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ? 'question' order by e.position desc limit 1) as question
       from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${IN_SCOPE}
        and ((i.class = 'not-started' and ${ROOT} = 'proposal') or exists (select 1 from jsonb_array_elements(k.definition -> 'states') st where st ->> 'id' = i.state and coalesce((st ->> 'waits')::boolean, false)))
      order by i.key`,
    [orgId, scope],
  );
  for (const r of asks) out.push({ id: `ask:${r.key}`, kind: 'ask', line: r.root === 'proposal' ? `${r.key} ${t(r.title)} waits for its owner to accept or decline it` : `${r.key} ${t(r.title)} waits for an answer${r.question ? `: ${clip(r.question, 160)}` : ''}`, address: r.root === 'proposal' ? `${r.key}#diff` : `${r.key}#notes` });

  const spend = await db.query<{ currency: string; amount: string; runs: number }>(
    `select e.data -> 'run' -> 'cost' ->> 'currency' as currency, sum((e.data -> 'run' -> 'cost' ->> 'amount')::numeric)::text as amount, count(*)::int as runs
       from item_events e join items i on i.id = e.item_id where e.org_id = $1 and e.type = 'ran' and e.data -> 'run' ? 'cost' and e.at > $3 and e.at <= $4 and ${IN_SCOPE} group by 1 order by 1`,
    p,
  );
  for (const s of spend) out.push({ id: `spend:${s.currency}`, kind: 'spend', line: `Runs cost ${Number(s.amount).toFixed(2)} ${s.currency} across ${s.runs} run${s.runs === 1 ? '' : 's'} since ${dayOf(from)}`, address: `scopes/${scope}` });
  return out;
}
