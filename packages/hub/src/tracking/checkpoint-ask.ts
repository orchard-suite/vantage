/**
 * A checkpoint's ask (VAN-3161): when a round of a checkpoint opens, each
 * person whose review holds it gets one task in their own space's task
 * list, due the day the round is due, that opens their pack. The hub files
 * it on the daily pass, once per person and round, and never again when
 * its person discarded it. A weekly check-in asks only when a goal needs
 * its owner: they did not say how sure they are of it this week, or its
 * number went stale. It files none while an earlier week's ask is open.
 * Marking the task done says the person sent the round on. A round that
 * opens reads its person's source measures again.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { liveWorkspace } from '../in-service.ts';
import { askOf, packHref } from './checkpoint-read.ts';
import { refreshSources } from './checkpoint-refresh.ts';
import { mint } from './codes.ts';
import { holdSubject, itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { dueOf, freshSince, needsOwner, openRound, roundYear, staleText } from './goal-checkpoint.ts';
import { goalSettings, type Checkpoint } from './goal-settings.ts';
import { kindById, kindsIn, startState } from './kinds.ts';
import { GOAL_ROOT, leadKind } from './my-goals.ts';
import { noticeWrite, type Appended } from './notify-items.ts';
import { defaultsFor } from './owner.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';
import { taskKindIn } from './projects.ts';
import { append, HUB } from './store.ts';
import { saveBody } from './write.ts';

/** One goal a person owns, as the pass reads it. */
interface OwnedGoal {
  readonly id: string;
  readonly workspaceId: string;
  readonly owner: string;
  readonly kindId: string;
  readonly own: boolean;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly measured: Date | null;
}

/** Every goal a person owns in a year, in an organization, by person. */
async function ownedGoals(db: Db, orgId: string, year: number): Promise<Map<string, OwnedGoal[]>> {
  const rows = await db.query<OwnedGoal>(
    `select i.id, i.workspace_id as "workspaceId", i.owner_id as owner, i.kind_id as "kindId", (w.kind = 'personal' and w.owner_user_id = i.owner_id) as own, i.state, i.class, i.labels,
            (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'measured') as measured
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.owner_kind = 'user' and ${GOAL_ROOT} and ${liveWorkspace('w')}
        and (i.labels ->> 'year' = $2 or (i.labels ->> 'start' <= $4 and i.labels ->> 'end' >= $3))
      order by i.owner_id, i.key`,
    [orgId, String(year), `${year}-01-01`, `${year}-12-31`],
  );
  const out = new Map<string, OwnedGoal[]>();
  for (const r of rows) out.set(r.owner, [...(out.get(r.owner) ?? []), r]);
  return out;
}

/** How many of a person's goals need them at a weekly check-in. */
function needing(goals: readonly OwnedGoal[], list: readonly Checkpoint[], c: Checkpoint, round: string): number {
  const since = freshSince(list, dueOf(c, round));
  return goals.filter((g) => {
    const target = g.labels['target'];
    const at = g.labels['confidence_at'];
    const stale = staleText({ how: g.labels['measure'] === 'source' ? 'source' : 'manual', target: typeof target === 'number' ? target : undefined, last: g.measured ? new Date(g.measured).toISOString() : undefined }, since);
    return g.state !== 'dropped' && needsOwner({ done: g.class === 'done', confidenceAt: typeof at === 'string' ? at : undefined, stale }, round);
  }).length;
}

/** What an ask says: its title, and how to answer it. */
function words(c: Checkpoint, round: string, href: string, need: number): { readonly title: string; readonly body: string } {
  const where = c.system ?? 'your review system';
  if (c.every)
    return {
      // The title says what to do and to what, first (VAN-0023).
      title: `Update ${need === 1 ? 'your goal' : `${need} of your goals`} for the ${c.name.toLowerCase()}, week of ${round}`,
      body: `${need === 1 ? 'One of your goals needs' : `${need} of your goals need`} you this week: say how sure you are of it, and measure a number that is out of date.\n\n[Open your check-in](${href}).\n\nMark this task done when you are through.`,
    };
  return {
    title: `Copy your goals into ${where} for the ${c.name} ${round}`,
    body: `Your ${c.name} is due ${dueOf(c, round)}. Your pack holds every goal with its fields, ready to copy into ${where}.\n\n[Open your pack](${href}).\n\nMark this task done once you sent it on. That keeps the pack as you sent it.`,
  };
}

/** Files one person's ask for a round, unless they have it already; answers what was written. */
async function fileAsk(ctx: AppContext, orgId: string, person: string, c: Checkpoint, round: string, need: number): Promise<Appended | undefined> {
  const db = ctx.db;
  if (await askOf(db, orgId, person, c.id, round)) return undefined;
  // A week nobody answered is still asked: its ask stands, and a second never piles on it.
  if (c.every && (await askOf(db, orgId, person, c.id))) return undefined;
  const space = await maybe<{ id: string; slug: string }>(db, "select id, slug from workspaces where org_id = $1 and kind = 'personal' and owner_user_id = $2 and disabled_at is null", [orgId, person]);
  const kind = space ? taskKindIn(await kindsIn(db, orgId, [space.id])) : undefined;
  // A person with no task list of their own is asked nowhere; their pack stands at their goals all the same.
  if (!space || !kind) return undefined;
  const def = kind.definition;
  const members = await membersOf(db, orgId, def);
  const at = await defaultsFor(db, orgId, kind.workspace_id, null);
  const start = startState(def);
  const id = randomId();
  const { title, body } = words(c, round, packHref(space.slug, c.id, round), need);
  return itemTransaction(db, async (tx) => {
    // A second pass that raced this one finds the ask filed once it holds the subject.
    await holdSubject(tx, orgId, 'checkpoint-ask', person, c.id, round);
    if (await askOf(tx, orgId, person, c.id, round)) return undefined;
    const { series, number, key } = await mint(tx, kind);
    const data: EventData = { type: 'created', key, number, series, kindId: kind.id, workspaceId: kind.workspace_id, ref: null, title, state: start.id, class: start.class, askerId: null, labels: { due: dueOf(c, round), checkpoint: c.id, round }, revision: null, bodyId: await saveBody(tx, orgId, id, body), owner: { kind: 'user', id: person }, scope: at.scope };
    const after = await append(tx, { orgId, itemId: id, before: undefined, data, actor: HUB, key: undefined, answer: `filed ${key}: ${title}`, named: (x) => namedBy(def, x, members) });
    return { before: undefined, after, data };
  });
}

/** The daily pass for one organization: files the ask of every round that is open on a day, for each person whose review holds it. Answers the keys it filed. */
export async function fileAsks(ctx: AppContext, orgId: string, day: string): Promise<string[]> {
  const now = Number(day.slice(0, 4));
  const lists = new Map<string, readonly Checkpoint[]>();
  const filed: Appended[] = [];
  const opened = new Map<string, readonly OwnedGoal[]>();
  // A round of next year may open before the year turns.
  for (const year of [now, now + 1]) {
    for (const [person, goals] of await ownedGoals(ctx.db, orgId, year)) {
      const lead = leadKind(goals);
      if (!lead) continue;
      if (!lists.has(lead)) lists.set(lead, goalSettings((await kindById(ctx.db, lead))?.definition ?? {}).checkpoints);
      const list = lists.get(lead)!;
      for (const c of list) {
        const round = openRound(c, day);
        // A round asks about the goals of its own review year.
        if (!round || roundYear(round) !== year) continue;
        const need = c.every ? needing(goals, list, c, round) : 0;
        if (c.every && !need) continue;
        const made = await fileAsk(ctx, orgId, person, c, round, need);
        if (made) filed.push(made);
        if (made) opened.set(`${person} ${year}`, goals);
      }
    }
  }
  if (filed.length) await noticeWrite(ctx, HUB, filed);
  // Fresh numbers come first: a round that opened reads its person's source measures again.
  let queued = 0;
  for (const goals of opened.values()) queued += (await refreshSources(ctx, goals)).queued;
  ctx.log.info('checkpoint.asks', { orgId, day, filed: filed.length, sourceRuns: queued });
  return filed.map((a) => a.after.key);
}
