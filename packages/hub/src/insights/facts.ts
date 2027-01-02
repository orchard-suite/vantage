/**
 * The facts the detectors read (VAN-3032), gathered once per run for one
 * organization: waits on outside tickets, agents' runs on open items, run
 * spend per scope and week, the forecast's milestones, work under way and its last event, the
 * editions of standards the machine gate refused for a departure, the
 * scopes whose steward names nobody, and the spaces holding two kinds of one job.
 */
import type { Db } from '../db/db.ts';
import { PROSE_WORD, namePatternSql } from '../text/retired-words.ts';
import { dayOf } from '../day.ts';
import { agentLabels } from '../auth/agents.ts';
import { parseTicket } from '../tracking/tickets.ts';
import { TICKET_NOT_CLOSED, TICKET_UNREADABLE } from '../tracking/sql-rules.ts';
import { forecastOf } from '../forecast/plan.ts';
import { scopeName } from '../standards/model.ts';
import type { DoubleKind, EstimateFit, Facts, LostSteward, RunTrouble, SizeFit, StaleRef, UnusedSpace } from './detector.ts';
import type { SetupSpace } from '../setup/readers.ts';
import { UNUSED_DAYS, unusedSetup } from '../setup/unused.ts';
import { jobOf, type KindDef } from '../tracking/kinds.ts';
import { cameBackFacts, gradeFacts, spendFacts, waitFacts } from './work-facts.ts';
import { qualifiedRef } from '@vantage/model';
import type { Retire } from '../decisions/types.ts';
import { stewardOf } from '../tracking/owner.ts';
import { tallyRuns, type RunEvent } from './detectors/run-trouble.ts';
import { inService } from '../in-service.ts';
import { SIZE_DAYS } from '../tracking/size-scale.ts';
import { ITEM_TIME_SQL } from '../tracking/sizes.ts';
import { healthFacts } from './health.ts';
import { writerMisses } from '../tracking/card-misses.ts';
import { placeSql } from '../tracking/item-facts.ts';
import { pointsWorse } from '../friction/point-watch.ts';
import { correctionsOf } from '../sprout/corrections-read.ts';
import { codeGaps } from './code-gaps.ts';
import { agingWork } from './aging.ts';
import { helpGaps } from './help-gaps.ts';
import { missedWords } from '../searches/missing.ts';
import { sameTexts, undefinedWords } from './page-facts.ts';
import { stalePages } from '../pages/stale-pages.ts';
import { darkSpots } from '../estate/spots.ts';

const SCOPE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';
/** The item (aliased `i`) is not one of the hub's own insight cards: a card about a scope is never that scope's work. */
const NOT_INSIGHT = "not exists (select 1 from item_kinds k where k.id = i.kind_id and k.root = 'insight')";

async function runs(db: Db, orgId: string, now: Date): Promise<RunTrouble[]> {
  const rows = await db.query<{ item_id: string; key: string; scope: string | null; type: RunEvent['type']; at: Date; agent: string | null; claim_agent: string | null; run: string | null; until: string | null; proof: number | null }>(
    `select i.id as item_id, i.key, ${SCOPE} as scope, e.type, e.at, e.agent_id as agent, e.data ->> 'agentId' as claim_agent, e.data ->> 'run' as run, e.data ->> 'until' as until, jsonb_array_length(e.data -> 'run' -> 'proof') as proof
       from items i cross join lateral (select * from item_events x where x.item_id = i.id and x.type in ('claimed', 'ran', 'released', 'moved') and x.at > $2) e
      where i.org_id = $1 and i.class in ('not-started', 'in-progress') and i.updated_at > $2 and ${inService('i.workspace_id')}
        and exists (select 1 from item_events c where c.item_id = i.id and c.type = 'claimed' and c.data ->> 'agentId' is not null)
      order by i.id, e.position`,
    [orgId, new Date(now.getTime() - 30 * 86_400_000)],
  );
  const byItem = new Map<string, { key: string; scope: string | null; events: RunEvent[] }>();
  for (const r of rows) {
    const x = byItem.get(r.item_id) ?? byItem.set(r.item_id, { key: r.key, scope: r.scope, events: [] }).get(r.item_id)!;
    x.events.push({ type: r.type, at: new Date(r.at).toISOString(), agent: r.type === 'claimed' ? r.claim_agent : r.agent, ...(r.run && r.type === 'claimed' ? { run: r.run } : {}), ...(r.until ? { until: r.until } : {}), ...(r.type === 'ran' ? { proof: Number(r.proof ?? 0) } : {}) });
  }
  const out: { item: string; scope: string | null; agentId: string; lapsed: number; failed: number }[] = [];
  for (const x of byItem.values()) for (const [agentId, t] of tallyRuns(x.events, now.toISOString())) out.push({ item: x.key, scope: x.scope, agentId, ...t });
  const labels = await agentLabels(db, out.map((o) => o.agentId));
  return out.map(({ agentId, ...o }) => ({ ...o, agent: labels.get(agentId) ?? 'an agent' }));
}

/** What people call each scope, by its id. */
async function scopeNames(db: Db, orgId: string): Promise<ReadonlyMap<string, string>> {
  return new Map((await db.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [orgId])).map((s) => [s.id, s.name]));
}

/**
 * The scopes that serve a workspace or open work and whose steward resolves to nobody (VAN-3024).
 * An insight card is not work: the card this check files in a scope must not make that scope a finding.
 * A top scope that names no steward is the admins' to hold, not a finding; a scope whose steward
 * is another such scope folds into that scope's finding (VAN-3100).
 */
async function lostStewards(db: Db, orgId: string): Promise<LostSteward[]> {
  const rows = await db.query<{ id: string; name: string; parent: string | null; steward: string | null; workspaces: string[] | null; ownerless: number; names_scope: boolean }>(
    `select s.id, s.name, s.parent, s.steward,
            (select array_agg(w.slug order by w.slug) from workspaces w where w.org_id = s.org_id and w.scope = s.id and w.disabled_at is null) as workspaces,
            (select count(*)::int from items i where i.org_id = s.org_id and ${placeSql()} = s.id and i.class in ('not-started', 'in-progress') and i.owner_id is null and ${NOT_INSIGHT} and ${inService('i.workspace_id')}) as ownerless,
            exists (select 1 from scopes t where t.org_id = s.org_id and t.id = s.steward) as names_scope
       from scopes s where s.org_id = $1
        and not (s.parent is null and s.steward is null)
        and (exists (select 1 from workspaces w where w.org_id = s.org_id and w.scope = s.id and w.disabled_at is null)
          or exists (select 1 from items i where i.org_id = s.org_id and i.scope = s.id and i.class in ('not-started', 'in-progress') and ${NOT_INSIGHT} and ${inService('i.workspace_id')}))
      order by s.id`,
    [orgId],
  );
  const lost: LostSteward[] = [];
  for (const r of rows) if (!(await stewardOf(db, orgId, r.id))) lost.push({ scope: r.id, name: r.name, parent: r.parent, steward: r.steward, namesScope: r.names_scope, namedBy: [], ownerless: Number(r.ownerless), workspaces: r.workspaces ?? [] });
  const byId = new Map(lost.map((s) => [s.scope, s]));
  // The finding a scope folds into: the end of its chain of scope stewards that are findings too.
  const rootOf = (s: LostSteward): LostSteward => {
    const seen = new Set([s.scope]);
    let at = s;
    for (let next = at.namesScope && at.steward ? byId.get(at.steward) : undefined; next && !seen.has(next.scope); next = at.namesScope && at.steward ? byId.get(at.steward) : undefined) {
      seen.add(next.scope);
      at = next;
    }
    return at;
  };
  const out = new Map<string, LostSteward>();
  for (const s of lost) {
    const root = rootOf(s);
    const was = out.get(root.scope) ?? root;
    out.set(root.scope, root === s ? was : { ...was, namedBy: [...was.namedBy, s.name], ownerless: was.ownerless + s.ownerless, workspaces: [...was.workspaces, ...s.workspaces] });
  }
  return [...out.values()];
}

/** Whether record `s` names a record on purpose: in supersedes or related. */
const NAMES_ON_PURPOSE = (id: string): string => `(s.related ? ${id} or coalesce(s.supersedes_id = ${id}, false))`;

/** A field as a retired name is looked for in it: for a word of prose, with each span in code font taken out, since a name a file types keeps its old word; for a typed name, whole. */
const prose = (field: string, word: boolean): string => !word ? field : `regexp_replace(${field}, '\`[^\`]*\`', '', 'g')`;

const RECORD_SCOPE = '(select w.scope from decision_registries g join workspaces w on w.id = g.workspace_id where g.id = s.registry_id)';

/**
 * What accepted records still say that later records replaced (VAN-3072):
 * a citation in prose of a superseded record, a related record that was
 * declined or deprecated, and a name a later accepted record retired, in a
 * record decided before it. A record that names the old one on purpose is
 * not stale: the record that replaced it, and one that names it in
 * supersedes or related. A record that cites one that changed in
 * place after it was written is stale too, until someone reads it against
 * the record as it stands (VAN-3087). `recordId` narrows it to one record.
 */
export async function staleRefs(db: Db, orgId: string, recordId?: string): Promise<StaleRef[]> {
  const out: StaleRef[] = [];
  // A related record is kept by id, so its citation is the record's own; prose keeps the words as written.
  const cites = await db.query<{ id: string; prefix: string; number: number; scope: string | null; cited_as: string; place_kind: string; place_id: string; status: string; next_prefix: string | null; next_number: number | null }>(
    `select s.id, sr.prefix, s.number, ${RECORD_SCOPE} as scope, case when c.place_kind = 'related' then tr.prefix || '-' || lpad(t.number::text, 4, '0') else c.cited_as end as cited_as,
            c.place_kind, c.place_id, t.status, nr.prefix as next_prefix, n.number as next_number
       from (select case when source_kind = 'document' then source_id end as document_id, case when source_kind = 'record' then source_id end as source_decision_id, version_id, place_kind, place_id, written_as as cited_as, target_id as decision_id, org_id from links where rel = 'cites') c join decisions s on s.id = c.source_decision_id join decision_registries sr on sr.id = s.registry_id
       join decisions t on t.id = c.decision_id join decision_registries tr on tr.id = t.registry_id
       left join decisions n on n.id = t.superseded_by_id left join decision_registries nr on nr.id = n.registry_id
      where c.org_id = $1 and s.status = 'accepted' and ($2::text is null or s.id = $2)
        and ((t.status = 'superseded' and n.id is not null and c.place_kind = 'body' and n.id <> s.id and not ${NAMES_ON_PURPOSE('t.id')})
          or (t.status in ('declined', 'deprecated') and c.place_kind = 'related'))
      order by sr.prefix, s.number, c.cited_as`,
    [orgId, recordId ?? null],
  );
  const seen = new Set<string>();
  for (const c of cites) {
    const record = qualifiedRef(c.prefix, c.number);
    const key = `${record} ${c.cited_as}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (c.status === 'superseded') {
      const by = qualifiedRef(c.next_prefix!, c.next_number!);
      out.push({ record, recordId: c.id, scope: c.scope, why: 'superseded', cited: c.cited_as, by, use: by, where: c.place_id });
    } else out.push({ record, recordId: c.id, scope: c.scope, why: 'withdrawn', cited: c.cited_as, where: 'related' });
  }
  // A record that cites one whose substance changed after its own last took shape was written against the old version (VAN-3087).
  const since = (d: string): string => `(select min(v.created_at) from decision_revisions v where v.decision_id = ${d}.id and v.substance = ${d}.substance)`;
  const changed = await db.query<{ id: string; prefix: string; number: number; scope: string | null; cited_as: string; place_id: string; substance: string; t_prefix: string; t_number: number }>(
    `select distinct on (s.id, t.id) s.id, sr.prefix, s.number, ${RECORD_SCOPE} as scope, case when c.place_kind = 'related' then tr.prefix || '-' || lpad(t.number::text, 4, '0') else c.written_as end as cited_as,
            c.place_id, t.substance, tr.prefix as t_prefix, t.number as t_number
       from links c join decisions s on s.id = c.source_id join decision_registries sr on sr.id = s.registry_id
       join decisions t on t.id = c.target_id join decision_registries tr on tr.id = t.registry_id
      where c.org_id = $1 and c.rel = 'cites' and c.source_kind = 'record' and c.place_kind in ('body', 'related') and s.status = 'accepted' and t.status = 'accepted' and s.id <> t.id and ($2::text is null or s.id = $2)
        and t.substance is not null and ${since('t')} > ${since('s')}
        and exists (select 1 from decision_revisions o where o.decision_id = t.id and o.substance is distinct from t.substance and o.created_at < ${since('t')})
      order by s.id, t.id, c.place_kind`,
    [orgId, recordId ?? null],
  );
  for (const c of changed) out.push({ record: qualifiedRef(c.prefix, c.number), recordId: c.id, scope: c.scope, why: 'changed', cited: c.cited_as, by: qualifiedRef(c.t_prefix, c.t_number), version: c.substance, where: c.place_id });
  const retiring = await db.query<{ id: string; prefix: string; number: number; retires: Retire[] }>(
    "select d.id, r.prefix, d.number, d.retires from decisions d join decision_registries r on r.id = d.registry_id where d.org_id = $1 and d.status = 'accepted' and d.decided_on is not null and jsonb_array_length(d.retires) > 0",
    [orgId],
  );
  for (const r of retiring) {
    const by = qualifiedRef(r.prefix, r.number);
    for (const name of r.retires) {
      // A whole word in the record's own prose outside code font, its title included, decided before or after the record that retired it.
      const { op, pattern } = namePatternSql(name.name);
      const word = PROSE_WORD.test(name.name);
      const users = await db.query<{ id: string; prefix: string; number: number; scope: string | null; field: string }>(
        `select s.id, sr.prefix, s.number, ${RECORD_SCOPE} as scope,
                case when ${prose('s.title', word)} ${op} $3 then 'title' when ${prose('s.decision', word)} ${op} $3 then 'decision' when ${prose('s.context', word)} ${op} $3 then 'context' when ${prose('s.design', word)} ${op} $3 then 'design' else 'consequences' end as field
           from decisions s join decision_registries sr on sr.id = s.registry_id
          where s.org_id = $1 and s.status = 'accepted' and s.id <> $2 and ($4::text is null or s.id = $4)
            and (${prose('s.title', word)} ${op} $3 or ${prose('s.decision', word)} ${op} $3 or ${prose('s.context', word)} ${op} $3 or ${prose('s.design', word)} ${op} $3 or ${prose('s.consequences', word)} ${op} $3)
            and not ${NAMES_ON_PURPOSE('$2')}
          order by sr.prefix, s.number`,
        [orgId, r.id, pattern, recordId ?? null],
      );
      for (const u of users) out.push({ record: qualifiedRef(u.prefix, u.number), recordId: u.id, scope: u.scope, why: 'retired', cited: name.name, by, use: name.use, where: u.field });
    }
  }
  return out;
}

/** Everything the detectors read, for one organization now. */
export async function gatherFacts(db: Db, orgId: string, now = new Date()): Promise<Facts> {
  const today = dayOf(now);
  const forecast = await forecastOf(db, orgId, now);
  const ids = Object.keys(forecast.milestones);
  const scopes = ids.length ? new Map((await db.query<{ id: string; scope: string | null }>(`select i.id, ${SCOPE} as scope from items i where i.id = any($1::text[])`, [ids])).map((r) => [r.id, r.scope])) : new Map<string, string | null>();
  const milestones = Object.entries(forecast.milestones).flatMap(([id, m]) => (m.date && m.p85 ? [{ key: m.key, scope: scopes.get(id) ?? null, date: m.date, p85: m.p85 }] : []));
  const ticketWaits = (
    await db.query<{ key: string; scope: string | null; target: string; since: Date; unreadable: boolean }>(
      `select i.key, ${SCOPE} as scope, l.target, ${TICKET_UNREADABLE} as unreadable, (select max(e.at) from item_events e where e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = l.rel and e.data ->> 'target' = l.target) as since
         from item_links l join items i on i.id = l.item_id where i.org_id = $1 and l.rel = 'waits-on' and l.target like 'ticket:%' and i.class in ('not-started', 'in-progress') and ${TICKET_NOT_CLOSED} and ${inService('i.workspace_id')}`,
      [orgId],
    )
  ).map((r) => ({ item: r.key, scope: r.scope, ticket: parseTicket(r.target)?.key ?? r.target, unreadable: r.unreadable, since: dayOf(r.since ?? now) }));
  const departures = (await db.query<{ scope: string; version: number; problems: string[] }>("select scope, version, problems from standard_editions where org_id = $1 and state = 'refused'", [orgId]))
    .map((r) => ({ scope: scopeName(r.scope), version: Number(r.version), problems: r.problems.filter((x) => x.includes('departs from')) }))
    .filter((d) => d.problems.length);
  return { today, stalePages: await stalePages(db, orgId, now), darkSpots: await darkSpots(db, orgId), codeGaps: await codeGaps(db, orgId, now), aging: await agingWork(db, orgId, now), searchMisses: await missedWords(db, orgId), helpGaps: await helpGaps(db, orgId, now), undefinedWords: await undefinedWords(db, orgId), sameTexts: await sameTexts(db, orgId), ticketWaits, runs: await runs(db, orgId, now), scopeNames: await scopeNames(db, orgId), spend: await spendFacts(db, orgId, today), cameBack: await cameBackFacts(db, orgId, today), waits: await waitFacts(db, orgId, today), milestones, departures, lostStewards: await lostStewards(db, orgId), stale: await staleRefs(db, orgId), doubles: await doubleKinds(db, orgId), unused: await unusedSpaces(db, orgId, now), sizes: await sizeFits(db, orgId), estimates: await estimateFits(db, orgId), cardMisses: await writerMisses(db, orgId), health: await healthFacts(db, orgId), grades: await gradeFacts(db, orgId, today), frictionWorse: await pointsWorse(db, orgId, now), corrections: (await correctionsOf(db, orgId, now)).kinds };
}

/** The spaces in service whose own kinds of work have setup nobody used in the window they read (VAN-3179 point 8). */
async function unusedSpaces(db: Db, orgId: string, now: Date): Promise<UnusedSpace[]> {
  const spaces = await db.query<SetupSpace & { name: string; scope: string | null }>(`select w.id, w.slug, w.name, w.scope, w.settings from workspaces w where w.org_id = $1 and ${inService('w.id')} and exists (select 1 from item_kinds k where k.workspace_id = w.id and k.document_id is not null) order by w.slug`, [orgId]);
  const out: UnusedSpace[] = [];
  for (const w of spaces) {
    const u = await unusedSetup(db, orgId, w, UNUSED_DAYS, now);
    if (u.lines.length) out.push({ workspace: w.slug, name: w.name, scope: w.scope, days: u.days, lines: u.lines });
  }
  return out;
}

/** The spaces in service that hold two or more kinds of one job a space keeps one kind for (VAN-3103). */
async function doubleKinds(db: Db, orgId: string): Promise<DoubleKind[]> {
  const rows = await db.query<{ slug: string; name: string; scope: string | null; address: string; kind: string; definition: KindDef; items: number; document: string }>(
    `select w.slug, w.name, w.scope, k.address, k.name as kind, k.definition, d.slug as document, (select count(*)::int from items i where i.kind_id = k.id) as items
       from item_kinds k join workspaces w on w.id = k.workspace_id join documents d on d.id = k.document_id where k.org_id = $1 and ${inService('w.id')} order by w.slug, k.address`,
    [orgId],
  );
  const by = new Map<string, DoubleKind>();
  for (const r of rows) {
    const job = jobOf(r.definition);
    if (!job) continue;
    const key = `${r.slug} ${job}`;
    const was = by.get(key) ?? { workspace: r.slug, name: r.name, scope: r.scope, job, kinds: [] };
    by.set(key, { ...was, kinds: [...was.kinds, { address: r.address, name: r.kind, items: Number(r.items), document: `${r.slug}/${r.document}` }] });
  }
  return [...by.values()].filter((d) => d.kinds.length > 1);
}

/** Per scope, kind, and size, the items finished lately that a run worked, and how many took more than one run (VAN-0007). */
async function sizeFits(db: Db, orgId: string): Promise<SizeFit[]> {
  const rows = await db.query<{ scope: string | null; address: string; name: string; size: string; finished: number; over: number; worst: string[] | null }>(
    `select ${SCOPE} as scope, k.address, k.name, i.labels ->> 'size' as size, count(*)::int as finished, count(*) filter (where r.runs > 1)::int as over,
            (array_agg(i.key || ' ' || r.runs order by r.runs desc, i.key) filter (where r.runs > 1))[1:5] as worst
       from items i join item_kinds k on k.id = i.kind_id left join item_times t on t.item_id = i.id cross join lateral (select greatest(i.runs, t.runs) as runs) r
      where i.org_id = $1 and i.class = 'done' and r.runs > 0 and i.labels ? 'size' and i.state_since > now() - make_interval(days => $2) and ${inService('i.workspace_id')}
      group by 1, 2, 3, 4 order by 2, 4`,
    [orgId, SIZE_DAYS],
  );
  return rows.map((r) => ({ scope: r.scope, kind: r.address, name: r.name, size: r.size, finished: Number(r.finished), over: Number(r.over), worst: (r.worst ?? []).map((w) => ({ key: w.split(' ')[0]!, runs: Number(w.split(' ')[1]) })) }));
}

/** Per scope and kind, the items finished lately whose claims carried an estimate, and how far over their real time those ran (VAN-3124). */
async function estimateFits(db: Db, orgId: string): Promise<EstimateFit[]> {
  const rows = await db.query<{ scope: string | null; address: string; name: string; scored: number; ratio: number; worst: string[] | null }>(
    `select ${SCOPE} as scope, k.address, k.name, count(*)::int as scored, percentile_cont(0.5) within group (order by r.ratio) as ratio,
            (array_agg(i.key || ' ' || r.ratio order by r.ratio desc, i.key))[1:5] as worst
       from items i join item_kinds k on k.id = i.kind_id cross join lateral (${ITEM_TIME_SQL('i')}) r
      where i.org_id = $1 and i.class = 'done' and r.ratio is not null and i.state_since > now() - make_interval(days => $2) and ${inService('i.workspace_id')}
      group by 1, 2, 3 order by 2`,
    [orgId, SIZE_DAYS],
  );
  return rows.map((r) => ({ scope: r.scope, kind: r.address, name: r.name, scored: Number(r.scored), ratio: Number(r.ratio), worst: (r.worst ?? []).map((w) => ({ key: w.split(' ')[0]!, ratio: Number(w.split(' ')[1]) })) }));
}
