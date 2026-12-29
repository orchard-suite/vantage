/**
 * The items that have a go, as the check reads them (VAN-5041 points 10 to
 * 13): one statement for the items with what holds each, who works it, and
 * what became of its last start, then its place in the lineup and who
 * moves it next.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { WAITS } from './facts.ts';
import type { Limit } from './fuse.ts';
import { kindById, type KindDef } from './kinds.ts';
import { placesIn, streamKinds, type Place } from './next.ts';
import { MACHINE, NUDGE_MINUTES, START_LIVE, type Go } from './go.ts';
import { standsOf, type Stand } from './go-stands.ts';
import { asksOf } from './question-shape.ts';
import { WAKE_HELD } from './wake-hold.ts';
import { budgetsSpent } from '../sprout/run-budget.ts';

/** An open question on an item, as the check tells one from another: by its id, never by its words. */
export interface OpenQuestion {
  readonly id: string;
  /** It is a step the person does, not a question they answer. */
  readonly step: boolean;
}

/** A part of an item, with its kind's states of class done. */
interface Part {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly doneStates: readonly string[];
  /** A run or a person holds it now. */
  readonly held: boolean;
  /** An open question on it waits on a person. */
  readonly asked: boolean;
  readonly questions: readonly OpenQuestion[];
}

/** An item as the check reads it. */
export interface Goal {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  /** Its workspace, by id. */
  readonly space: string;
  /** Its go, as the item keeps it. */
  readonly go: Go;
  readonly held: boolean;
  /** It, or an open part of it, is held: someone works it now. */
  readonly busy: boolean;
  readonly asked: boolean;
  /** It carries the question for the yes its start waits on (start-asks.ts), which is no question of its own. */
  readonly gated: boolean;
  /** Its open questions, oldest first. */
  readonly questions: readonly OpenQuestion[];
  readonly waits: boolean;
  /** The run that last claimed it. */
  readonly run: string | null;
  /** The check started it under this go, after a person or an agent last moved it, and no run on it or a part of it let go since; its proof moving it says nothing of that. On a person's machine a start that nothing took up holds for `NUDGE_MINUTES`, and past them only while its conversation is live. */
  readonly ordered: boolean;
  /** The place in the log of the newest start marked on it under this go, as this read saw it: a newer one under the item's lock is another pass's (go-check.ts). */
  readonly mark: string | null;
  /** Why the check could not start it: it waits for its person to press Start again. */
  readonly broke?: string;
  /** The check started it once, and a run on it or a part of it let go since. */
  readonly lapsed: boolean;
  /** The check started it, and a run on it or a part of it let go less than `NUDGE_MINUTES` ago: the next run may be taking it up. A builder whose turn ended, or whose machine cut it off (`rested`, `restarted`), settles at once: nothing else is on its way. */
  readonly settling: boolean;
  /** How many times the check started it since the work last gained something (a line met, a link such as new code, an answer, a wait that ended, a move, or a new go), less each start its machine cut off by starting again. */
  readonly starts: number;
  /** What its person let its runs spend, in US dollars, once a run spent it all: it goes on only when they say so. */
  readonly spent?: number;
  /** The session that waited on it resumes it (ORC-1021): it is still its waiter, or a wake holds it for that session. */
  readonly resumes: boolean;
  /** Its parts, so a part that ships is news. */
  readonly parts: readonly Part[];
  /** Its kind's states of class done: a move between two of them is no news. */
  readonly doneStates: readonly string[];
  /** Its person paused it: it starts only when they start it again. */
  readonly paused: boolean;
  /** Why a fuse holds it now: builders at once, or spend (VAN-3200); the hub starts it once the fuse lets go. */
  readonly fused: string | null;
  /** The limit behind `fused`. */
  readonly limit?: Limit;
  /** Its scope, else its workspace's: where the builder limit counts it. */
  readonly scope: string | null;
  /** Where it stands in its program's lineup (VAN-5055); none for an item in no epic, or one in a plan, whose order holds. */
  readonly place?: Place;
  /** Who moves it next, or each item at the end of what it waits on (go-stands.ts); none for an item closed. */
  readonly stands: readonly Stand[];
}

export const closed = (g: Pick<Goal, 'class'>): boolean => g.class === 'done' || g.class === 'parked';
/**
 * Under way: someone holds it or a part of it, or the check started it and
 * no run let go since, or one let go a moment ago. Its state says nothing
 * of that: an item its proof keeps in progress, or one handed to agents,
 * with nobody on it, is not under way, and the check starts it again. An
 * item the session that waited on it resumes is under way: the check never
 * starts a second worker beside it.
 */
export const started = (g: Goal): boolean => g.busy || g.ordered || g.settling || g.resumes;
export const named = (g: Pick<Goal, 'key' | 'title'>): string => `${g.key} (${g.title})`;
/** Only the hub moves it now: it, or every item at the end of its waits, waits on proof the hub reads. A worker started on it would find nothing to do. */
export const onProof = (g: Goal): boolean => !g.asked && g.stands.length > 0 && g.stands.every((s) => s.hub);

type GoalRow = Omit<Goal, 'doneStates' | 'fused' | 'limit' | 'broke' | 'place' | 'stands' | 'spent'> & { readonly kind_id: string; readonly org_id: string; readonly broke: string | null; readonly plan_id: string | null };

/** SQL for the open questions of the item aliased `a`, in the few words the check reads: the one for the yes a start waits on is its start's own, never news to whoever started it. */
const questionsOf = (a: string): string => `(select coalesce(jsonb_agg(jsonb_build_object('id', q ->> 'id', 'step', coalesce((q ->> 'step')::boolean, false)) order by n), '[]'::jsonb) from jsonb_array_elements(${a}.questions) with ordinality as x (q, n) where not (q ? 'gate'))`;

/**
 * SQL: a person stopped the builder of the item aliased `i` in the app it
 * runs in, and has neither spoken there nor started the item since. The end
 * of its last turn says so, with no limit named: one a limit cut goes on.
 * It is theirs to start again, as after a Stop on the item's page, however
 * its session closed.
 */
const HALTED = `exists (select 1 from sprout_conversations c
   where c.org_id = i.org_id and c.item_id = i.id and c.works = 'start' and c.settled_at is null and c.state = 'done' and c.ended_at > (i.go ->> 'at')::timestamptz
     and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))
     and (select case when e.body ->> 'limit' is null then e.body ->> 'outcome' end from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) = 'stopped')`;

/**
 * The items asked after, in a plan's order, then the newest go first, each with
 * whether it rests, its kind's done states, what its person said of it,
 * and who moves it next as told to `person`. An item its person started
 * past its wait no longer waits (VAN-3211). `failed` are starts whose
 * builder failed to open with no mark yet; `machine` says the hub opens the
 * ones that run on their person's machine. It opens each on a template.
 */
export async function goalsOf(ctx: AppContext, db: Db, ids: readonly string[], person: string | null, failed: ReadonlyMap<string, string>, machine: boolean): Promise<Goal[]> {
  if (!ids.length) return [];
  const since = `(i.go ->> 'position')::bigint`;
  const rows = await db.query<GoalRow>(
    `select i.id, i.key, i.title, i.class, i.workspace_id as space, i.kind_id, i.org_id, i.go, i.plan_id, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as scope,
            coalesce(s.at > greatest(coalesce((select max(m.position) from item_events m where m.item_id = i.id and m.type = 'moved' and m.actor_kind <> 'system'), 0), coalesce(g.at, 0), coalesce(v.at, 0)) and ((not $2::boolean and coalesce(nullif(trim(i.go ->> 'seat'), ''), '${MACHINE}') = '${MACHINE}') or s.time > now() - make_interval(mins => ${NUDGE_MINUTES}) or ${START_LIVE}), false) as ordered,
            s.at::text as mark, coalesce(s.at < g.at, false) as lapsed,
            coalesce(s.at < g.at and g.at > coalesce(v.at, 0) and coalesce(g.how, '') not in ('rested', 'restarted') and g.time > now() - make_interval(mins => ${NUDGE_MINUTES}), false) as settling,
            -- A start its machine cut off by starting again is the machine's, so it is no try.
            greatest(0, (select count(*)::int from item_events t where t.item_id = i.id and t.type = 'told' and t.data -> 'started' ? i.id and t.position > greatest(${since}, coalesce(gain.at, 0), coalesce(v.at, 0)))
                      - (select count(*)::int from item_events r where r.item_id = i.id and r.type = 'released' and r.data ->> 'how' = 'restarted' and r.position > greatest(${since}, coalesce(gain.at, 0), coalesce(v.at, 0)))) as starts,
            case when v.at > coalesce(s.at, 0) then v.failed end as broke,
            (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'key', p.key, 'title', p.title,
                       'held', p.class <> 'done' and (p.holders <> '[]'::jsonb or (p.claim_until is not null and p.claim_until > now())),
                       'asked', p.class not in ('done', 'parked') and ${asksOf('p')},
                       'questions', case when p.class in ('done', 'parked') then '[]'::jsonb else ${questionsOf('p')} end,
                       'doneStates', (select coalesce(jsonb_agg(st ->> 'id'), '[]'::jsonb) from item_kinds pk, jsonb_array_elements(pk.definition -> 'states') st where pk.id = p.kind_id and st ->> 'class' = 'done'))), '[]'::jsonb)
               from item_links pl join items p on p.id = pl.item_id where pl.rel = 'part-of' and pl.target = i.id) as parts,
            (i.holders <> '[]'::jsonb or (i.claim_until is not null and i.claim_until > now())) as held,
            ${HALTED} as paused,
            (i.waiter is not null or ${WAKE_HELD}) as resumes,
            ${asksOf('i')} as asked, jsonb_path_exists(i.questions, '$[*].gate') as gated,
            ${questionsOf('i')} as questions,
            ${WAITS} as waits,
            (select c.data ->> 'run' from item_events c where c.item_id = i.id and c.type = 'claimed' order by c.position desc limit 1) as run
       from items i
       -- The newest start the check made under this go.
       left join lateral (select t.position as at, t.at as time from item_events t where t.item_id = i.id and t.type = 'told' and t.data -> 'started' ? i.id and t.position > ${since} order by t.position desc limit 1) s on true
       -- What ended that start before a run took it up: it failed.
       left join lateral (select t.position as at, t.data -> 'failed' ->> i.id as failed from item_events t where t.item_id = i.id and t.type = 'told' and t.data -> 'failed' ? i.id and t.position > ${since} order by t.position desc limit 1) v on true
       -- The last time a run on the item or a part of it let go.
       left join lateral (select r.position as at, r.at as time, r.data ->> 'how' as how from item_events r
                           where (r.item_id = i.id or r.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))
                             and r.type in ('released', 'run-ended')
                           order by r.position desc limit 1) g on true
       left join lateral (select max(n.position) as at from item_events n
                           where (n.item_id = i.id or n.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))
                             and (n.type in ('ticked', 'linked', 'answered', 'waited', 'attached') or (n.type = 'moved' and n.actor_kind <> 'system'))) gain on true
      where i.id = any($1::text[]) and i.go is not null
      order by i.plan_rank collate "C" nulls last, i.go ->> 'at' desc, i.key`,
    [[...ids], machine],
  );
  const defs = new Map<string, KindDef | undefined>();
  const places = rows.length ? await placesIn(db, rows[0]!.org_id, await streamKinds(db, rows[0]!.org_id), rows.map((r) => r.id)) : new Map<string, Place>();
  const stands = rows.length ? await standsOf(ctx, rows[0]!.org_id, person, rows.filter((r) => !closed(r)).map((r) => r.id)) : new Map<string, Stand[]>();
  const spent = await budgetsSpent(db, rows.filter((r) => !closed(r)).map((r) => r.id));
  const goals: Goal[] = [];
  for (const r of rows) {
    if (!defs.has(r.kind_id)) defs.set(r.kind_id, (await kindById(db, r.kind_id))?.definition);
    const def = defs.get(r.kind_id);
    const busy = r.held || r.parts.some((x) => x.held);
    const broke = failed.get(r.id) ?? r.broke;
    goals.push({
      id: r.id,
      key: r.key,
      title: r.title,
      class: r.class,
      space: r.space,
      go: r.go,
      held: r.held,
      fused: null,
      scope: r.scope,
      busy,
      asked: r.asked,
      gated: r.gated,
      questions: r.questions,
      waits: r.waits && !r.go.past,
      run: r.run,
      ordered: r.ordered && !failed.has(r.id) && !spent.has(r.id),
      ...(broke ? { broke } : {}),
      mark: r.mark,
      lapsed: r.lapsed,
      settling: r.settling,
      starts: r.starts,
      ...(spent.has(r.id) ? { spent: spent.get(r.id)! } : {}),
      resumes: r.resumes,
      parts: r.parts,
      doneStates: def ? def.states.filter((x) => x.class === 'done').map((x) => x.id) : [],
      paused: r.go.paused === true || r.paused,
      stands: stands.get(r.id) ?? [],
      ...(places.get(r.id) && !r.plan_id ? { place: places.get(r.id)! } : {}),
    });
  }
  return goals;
}
