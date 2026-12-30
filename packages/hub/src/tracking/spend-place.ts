/**
 * What a run's spend was for: building, and the workspace that pays for
 * it, or talking. A run builds as a whole, since reading before the first
 * change is part of the change: it builds when a start opened it, when it
 * took an item, when a commit of it names one, or when its runtime said it
 * changed files often enough that it was no stray edit. A run that only
 * talked, planned, or kept notes builds nothing.
 *
 * Each report of a run that builds goes on one workspace: that of the item
 * the run held then; else of the item a commit named; else of the
 * repository it changed most since the report before; else where its last
 * report went, and its first ones where the next did. A repository no
 * workspace claims pays from none, and only the house's cap holds it.
 *
 * A Sprout chat on a person's own computer reports as a run too. Its turns
 * are kept as its person's use, so its reports are marked `chat` and
 * counted nowhere else.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { acts } from '../models/agent-acts.ts';
import { NOT_BUILDERS } from './go.ts';

/** How often a run must change files before it builds; a commit is this many by itself. */
export const BUILDS_AT = 3;

/** What a run changed so far in one repository, as its runtime tells it: how many times, and the workspace its pointer names. */
export const ChangedSchema = z.array(z.object({ repository: z.string().trim().min(1).max(300), workspace: z.string().trim().min(1).max(200).optional(), marks: z.number().int().min(1).max(1e6) }).strict()).max(60);
export type Changed = z.output<typeof ChangedSchema>;

/** One report of a run, as placing reads it. Without `changed`, its runtime does not tell. */
export interface PlacedReport {
  readonly at: number;
  readonly changed?: Changed | undefined;
}

/** What else says where a run worked, each with the workspace it was in. */
export interface Evidence {
  /** A start opened it, on an item here. */
  readonly started?: { readonly space: string | null } | undefined;
  /** The items it held, and until when. */
  readonly held: readonly { readonly from: number; readonly until: number; readonly space: string }[];
  /** Its commits that name an item. */
  readonly commits: readonly { readonly at: number; readonly space: string }[];
  /** The id of a workspace by the name a pointer gives it. */
  readonly spaces: ReadonlyMap<string, string>;
}

export interface Placed {
  readonly kind: 'building' | 'talking';
  readonly space: string | null;
}

const last = <T,>(xs: readonly T[], when: (x: T) => number): T | undefined => xs.reduce<T | undefined>((a, b) => (a === undefined || when(b) >= when(a) ? b : a), undefined);

/** Where each report of one run goes, oldest first. */
export function placesOf(reports: readonly PlacedReport[], e: Evidence): Placed[] {
  if (e.started) return reports.map(() => ({ kind: 'building', space: e.started!.space }));
  const marks = Math.max(0, ...reports.map((r) => (r.changed ?? []).reduce((n, c) => n + c.marks, 0)));
  if (!e.held.length && !e.commits.length && marks < BUILDS_AT) return reports.map(() => ({ kind: 'talking', space: null }));
  const seen = new Map<string, number>();
  let before = -Infinity;
  const spaces = reports.map((r): string | null | undefined => {
    const from = before;
    before = r.at;
    const gains = (r.changed ?? []).map((c) => ({ ...c, gain: c.marks - (seen.get(c.repository) ?? 0) }));
    for (const c of r.changed ?? []) seen.set(c.repository, c.marks);
    const held = last(e.held.filter((h) => h.from <= r.at && h.until > from), (h) => h.from);
    if (held) return held.space;
    const commit = last(e.commits.filter((c) => c.at <= r.at && c.at > from), (c) => c.at);
    if (commit) return commit.space;
    const most = last(gains.filter((g) => g.gain > 0), (g) => g.gain);
    return most ? ((most.workspace !== undefined ? e.spaces.get(most.workspace) : undefined) ?? null) : undefined;
  });
  // A report that says nothing goes where the one before it went, and the first ones where the next did; with none that says, all go where the run committed or held an item after its last one.
  let at = spaces.find((s) => s !== undefined) ?? e.commits[0]?.space ?? e.held[0]?.space ?? null;
  return spaces.map((s) => {
    if (s !== undefined) at = s;
    return { kind: 'building', space: at };
  });
}

/** The Sprout conversation a run is, when it is one: by its own name on the shared host, else by the seat it sits in on its person's machine. */
const CONVERSATION = `select c.id, c.works, c.job_run, (select i.workspace_id from items i where i.id = c.item_id) as space,
    exists (select 1 from sprout_turn_rows t where t.conversation_id = c.id and t.run is null) as counted
  from sprout_conversation_rows c
 where c.org_id = $1 and (c.id = case when $2 like '${HOSTED_RUN}%' then substr($2, ${HOSTED_RUN.length + 1}) end
    or c.id in (select h.conversation_id from runs r join sprout_hosted h on h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') where r.org_id = $1 and r.id = $2))
 limit 1`;

/** Works out what each report of a run spent since the one before it, and what that was for. Call it whenever a report or its evidence changes. */
export async function placeRun(db: Db, orgId: string, run: string): Promise<void> {
  const rows = await db.query<{ at: string; usd: string; kind: string | null; changed: unknown }>("select to_char(at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as at, usd::text as usd, kind, changed from run_spend where org_id = $1 and run = $2 order by run_spend.at", [orgId, run]);
  if (!rows.length) return;
  const reports = rows.map((r) => ({ at: Date.parse(r.at), changed: ChangedSchema.safeParse(r.changed).data }));
  const chat = await maybe<{ id: string; works: string | null; job_run: string | null; space: string | null; counted: boolean }>(db, CONVERSATION, [orgId, run]);
  const [held, commits, spaces] = await Promise.all([
    db.query<{ from: Date; until: Date | null; space: string }>(
      `select a.at as from, i.workspace_id as space,
              (select e.at from item_events e where e.item_id = a.item_id and e.position > a.position and (e.type = 'released' or (e.type = 'moved' and e.data ->> 'class' in ('done', 'parked'))) order by e.position limit 1) as until
         from ${acts('$1')} a join items i on i.id = a.item_id join item_kinds k on k.id = i.kind_id
        where a.type = 'claimed' and a.run = $2 and coalesce(k.root, '') <> all($3::text[])`,
      [orgId, run, [...NOT_BUILDERS]],
    ),
    db.query<{ at: Date; space: string }>('select c.at, i.workspace_id as space from run_commits c join items i on i.org_id = c.org_id and i.key = any(c.work) where c.org_id = $1 and c.run_id = $2', [orgId, run]),
    db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1 and slug = any($2::text[])', [orgId, [...new Set(reports.flatMap((r) => (r.changed ?? []).flatMap((c) => c.workspace ?? [])))]]),
  ]);
  const places = placesOf(reports, {
    ...(chat?.works === 'start' ? { started: { space: chat.space } } : {}),
    held: held.map((h) => ({ from: +new Date(h.from), until: h.until ? +new Date(h.until) : Infinity, space: h.space })),
    commits: commits.map((c) => ({ at: +new Date(c.at), space: c.space })),
    spaces: new Map(spaces.map((s) => [s.slug, s.id])),
  });
  // Its person's chat: the turns kept pay for it. A report from before its turns were kept stands as it was.
  const theirs = chat !== undefined && chat.works !== 'start' && chat.job_run === null;
  let top = 0;
  const now = rows.map((r, i) => {
    const spent = Math.max(0, Number(r.usd) - top);
    top = Math.max(top, Number(r.usd));
    const counted = theirs && (r.kind === 'chat' || (r.kind === null && chat.counted));
    return { at: r.at, spent, kind: counted ? 'chat' : places[i]!.kind, space: counted ? null : places[i]!.space };
  });
  await db.query(
    `update run_spend s set spent = x.spent, kind = x.kind, workspace_id = x.space
       from jsonb_to_recordset($3::jsonb) as x(at timestamptz, spent numeric, kind text, space text)
      where s.org_id = $1 and s.run = $2 and s.at = x.at and (s.spent, s.kind, s.workspace_id) is distinct from (x.spent::numeric(14, 6), x.kind, x.space)`,
    [orgId, run, JSON.stringify(now)],
  );
}

/** Marks what a chat on its person's own computer reported since its turn began as counted with its person's use, once that turn is kept. */
export async function countedAsChat(db: Db, orgId: string, conversationId: string, since: Date): Promise<void> {
  await db.query(
    `update run_spend s set kind = 'chat', workspace_id = null
      where s.org_id = $1 and s.at >= $3 and s.run in (select r.id from sprout_hosted h join runs r on r.org_id = $1 and h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') where h.conversation_id = $2 and h.session is not null)`,
    [orgId, conversationId, since],
  );
}

/** The net: places the runs nothing placed yet, the newest first. Answers how many. */
export async function placeUnplaced(db: Db, limit = 500): Promise<number> {
  const runs = await db.query<{ org_id: string; run: string }>('select org_id, run from run_spend where kind is null group by org_id, run order by max(at) desc limit $1', [limit]);
  for (const r of runs) await placeRun(db, r.org_id, r.run);
  return runs.length;
}
