/**
 * Item notices on their way out (VAN-6001). After a write commits, each of
 * its events is read by the rules in notices.ts and every notice is stored
 * for its people and handed to Dispatch, addressed to each one, through the
 * same path as a mention. Once a day the due pass finds what became due
 * soon or overdue; a run that stops before it finishes is told as it ends
 * (VAN-3080). A notice about a due date or a lapse is sent once per person
 * per thing it is about, however often it is found.
 */
import { jobActsFor } from '../jobs/triage.ts';
import { stepsOf } from './lanes.ts';
import { scopeNamed } from '../scopes/repo.ts';
import { ruleLabels } from './rules.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Audience } from './audience.ts';
import { notifyPerson } from '../notify/notify.ts';
import { askAnchor } from '../notify/ask.ts';
import { onPageNow } from '../notify/on-page.ts';
import { RUN_NOTICE_KINDS } from './notice-kinds.ts';
import { wake } from '../desk/snooze.ts';
import { saysAgent } from '../auth/agents-shown.ts';
import { clockOf, dayOf } from '../day.ts';
import { itemLink, workspaceSlug } from '../text/links.ts';
import { membersOf, selfApprovalOffIn } from './gate.ts';
import { kindById, rootOf } from './kinds.ts';
import { isRequest } from './risk.ts';
import { takesAnswers } from '../notify/reply-token.ts';
import { queueQuiet } from '../service-desk/quiet-queue.ts';
import { outsideWord } from './next-step.ts';
import { followWritten } from './follow-stand.ts';
import { targetsWritten } from './target-notices.ts';
import { readProof } from './worked.ts';
import { citedOn } from './align-read.ts';
import { addDays, newlyDue } from './due.ts';
import { clip, dueNotice, ownerPeople, teamsNamed, type Notice } from './notices.ts';
import { noteAnchor } from './note-events.ts';
import { inThread, mentionedIn } from './note-names.ts';
import { shippedNotices, type FollowedRequest } from './request-steps.ts';
import { waitsOnWork } from './request-work.ts';
import { outsideAsks } from './reply-hold.ts';
import { answersItself, asksSolved, plainSolved, solvedWith } from './solved.ts';
import { solvedLinks } from './solved-link.ts';
import { unfollowLink } from './unfollow.ts';
import { quietSpaces, readersNotices, wholeAmong } from './public-notices.ts';
import { HUB, type Actor } from './store.ts';
import type { EventData, ItemState } from './state.ts';
import { inService } from '../in-service.ts';

/** One event a write appended, with the item on either side of it. */
export interface Appended {
  readonly before: ItemState | undefined;
  readonly after: ItemState;
  readonly data: EventData;
  /** Who made it when it was not the write's own caller: the hub, moving an item on its proof. */
  readonly actor?: Actor;
}

/** The people in each team, by team id. */
export async function teamPeople(db: Db, teamIds: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!teamIds.length) return out;
  for (const r of await db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where team_id = any($1::text[])', [teamIds])) out.set(r.team_id, [...(out.get(r.team_id) ?? []), r.user_id]);
  return out;
}

/** How a notice names who acted: "Claude for Ada", or the person alone, whom the public view names. */
async function actorNamed(db: Db, orgId: string, actor: Actor): Promise<{ readonly label: string; readonly name?: string }> {
  if (actor.kind === 'system') return { label: 'The hub' };
  if (actor.kind === 'app' || !actor.userId) return { label: (actor.userId && (await ruleLabels(db, [actor.userId])).get(actor.userId)) || 'An app' };
  const person = (await maybe<{ label: string }>(db, 'select coalesce(email, display_name, subject) as label from users where id = $1', [actor.userId]))?.label ?? 'Someone';
  return actor.agentId ? { label: await saysAgent(db, orgId, { agent: actor.agentId, run: actor.run, user: actor.userId }, undefined), name: person } : { label: person };
}

/** Stores and sends each notice to each of its people, with the item's link, which opens a question at its card. One of a run skips whoever has the item in front of them. Answers the deliveries, which never reject. */
export async function sendNotices(ctx: AppContext, item: Pick<ItemState, 'orgId' | 'workspaceId' | 'key'>, notices: readonly Notice[]): Promise<Promise<void>[]> {
  if (!notices.length) return [];
  const deliveries: Promise<void>[] = [];
  for (const n of notices) {
    const at = n.about ?? item;
    const link = itemLink(ctx, await workspaceSlug(ctx, at.workspaceId), at.key);
    const part = n.ask?.id ?? n.at;
    const anchor = part ? `#${askAnchor(part)}` : n.note !== undefined ? `#${noteAnchor(n.note)}` : '';
    // A question a request puts to whoever follows it comes as its step, and needs them all the same.
    const needs = n.ask ? 'question' : n.kind;
    const there = RUN_NOTICE_KINDS.includes(needs) ? await onPageNow(ctx.db, item.orgId, at.key, n.to) : new Set<string>();
    if (there.size) ctx.log.info('item.notices.seen', { item: at.key, kind: n.kind, people: there.size });
    await wake(ctx.db, item.orgId, at.key, needs, n.to);
    const request = await requestAt(ctx, item.orgId, at.key);
    const about = request && n.note !== undefined && !n.about ? { note: { id: n.note, team: (n.audience ?? (await audienceAt(ctx.db, request, n.note))) === 'team' } } : {};
    for (const userId of n.to) {
      if (there.has(userId)) continue;
      const sent = await notifyPerson(ctx, { orgId: item.orgId, workspaceId: at.workspaceId, userId, kind: n.kind, title: n.title, body: n.text, link: `${link}${anchor}`, item: at.key, ...(n.ask ? { ask: n.ask } : {}), ...(n.once ? { once: n.once } : {}), ...(n.news ? { news: true as const } : {}), ...(n.follows ? { unfollow: await unfollowLink(ctx.config, n.follows, userId) } : {}), ...(n.solves && n.follows ? { says: await solvedLinks(ctx.config, n.follows, n.solves, userId) } : {}), ...(request ? { replies: { item: request, ...about, ...(n.ask || n.solves ? { question: n.ask?.id ?? n.solves } : {}), ...(n.follows ? { follows: true as const } : {}) } } : {}) });
      deliveries.push(sent.delivery);
    }
  }
  ctx.log.info('item.notices', { item: item.key, notices: notices.length, kinds: [...new Set(notices.map((n) => n.kind))] });
  return deliveries;
}

/** Who reads a note, by the event that said it: the team, unless it says the public. */
const audienceAt = async (db: Db, item: string, note: number): Promise<Audience> => ((await maybe<{ audience: Audience | null }>(db, "select data ->> 'audience' as audience from item_events where item_id = $1 and position = $2", [item, note]))?.audience ?? 'team');

/** The request a notice is about, by id, where its people may answer it by replying (VAN-3155); undefined for any other item, and on a hub that takes no answers. */
async function requestAt(ctx: AppContext, orgId: string, key: string): Promise<string | undefined> {
  if (!takesAnswers(ctx.config)) return undefined;
  const row = await maybe<{ id: string; kind_id: string }>(ctx.db, 'select id, kind_id from item_rows where org_id = $1 and key = $2', [orgId, key]);
  const kind = row && (await kindById(ctx.db, row.kind_id));
  return kind && isRequest(kind.definition) ? row.id : undefined;
}

/**
 * Tells the people an item names about the events a write appended. It
 * runs after the write commits, and a failure here is logged and never
 * undoes the write.
 */
export async function noticeWrite(ctx: AppContext, actor: Actor, appended: readonly Appended[]): Promise<Promise<void>[]> {
  const deliveries: Promise<void>[] = [];
  try {
    const names = new Map<Actor, Awaited<ReturnType<typeof actorNamed>>>();
    for (const a of appended) {
      // Whether a request is solved is asked in the notice that says it is resolved or answered, and a no is told by the move it makes.
      if (plainSolved(a.before, a.data) || (asksSolved(a) && (a.after.class === 'done' || (a.data.type === 'asked' && a.data.helped)))) continue;
      const by = a.data.type === 'noted' && answersItself(a) ? HUB : (a.actor ?? actor);
      const named = names.get(by) ?? names.set(by, await actorNamed(ctx.db, a.after.orgId, by)).get(by)!;
      const kind = await kindById(ctx.db, a.after.kindId);
      if (!kind) continue;
      const def = kind.definition;
      const members = await membersOf(ctx.db, a.after.orgId, def);
      const teams = await teamPeople(ctx.db, teamsNamed(a.after, members));
      const note = a.data.type === 'noted' || a.data.type === 'note-edited' || a.data.type === 'asked' ? a.data.text : a.data.type === 'answered' ? (a.data.text ?? '') : a.data.type === 'withdrawn' ? a.data.note : a.data.type === 'moved' ? (a.data.note ?? '') : '';
      const found = note ? await mentionedIn(ctx.db, a.after.orgId, a.after.workspaceId, note) : [];
      // An edited note tells only the people it newly names.
      const had = a.data.type === 'note-edited' && a.data.was ? new Set(await mentionedIn(ctx.db, a.after.orgId, a.after.workspaceId, a.data.was)) : new Set<string>();
      const mentioned = found.filter((u) => !had.has(u));
      const root = a.data.type === 'noted' ? a.data.re : a.data.type === 'note-settled' ? a.data.note : undefined;
      const thread = root === undefined ? undefined : await inThread(ctx.db, a.after.id, root);
      const scopeName = a.data.type === 'created' && a.after.scope ? (await scopeNamed(ctx.db, a.after.orgId, a.after.scope))?.name : undefined;
      const selfOff = (await selfApprovalOffIn(ctx.db, [a.after.workspaceId])).has(a.after.workspaceId);
      const jobs = await jobActsFor(ctx.db, def, a.after.workspaceId);
      const steps = await stepsOf(ctx.db, a.after);
      const line = a.data.type === 'moved' && a.after.class === 'parked' && a.after.askerId && !(await outsideAsks(ctx.db, a.after)) ? await citedOn(ctx.db, a.after.id) : undefined;
      const decider = a.data.type === 'moved' && (a.before?.class === 'parked' || a.before?.class === 'done') && a.after.askerId ? await deciderOf(ctx.db, a.after.id, a.data.from) : undefined;
      const shipped = a.data.type === 'moved' && by.kind === 'system' && a.after.class === 'done' && a.before?.class !== 'done' && rootOf(def) === 'request' ? await shippedFor(ctx.db, a.after) : [];
      const solves = solvedWith(appended, a);
      // What came back by mail is from its address, whoever the hub wrote it as.
      const who = a.data.type === 'noted' && a.data.outside ? { label: a.data.outside } : named;
      const notices = await readersNotices(ctx.db, { def, before: a.before, after: a.after, data: a.data, members, teams, actor: { userId: by.userId, person: by.kind === 'person', hub: by.kind === 'system', ...who }, mentioned, ...(thread ? { thread } : {}), ...(scopeName ? { scopeName } : {}), ...(decider ? { decider } : {}), ...(shipped.length ? { shipped } : {}), ...(solves.size ? { solves } : {}), today: dayOf(), soonDays: ctx.config.DUE_SOON_DAYS, selfOff, jobs, ...(steps ? { steps } : {}), ...(line ? { line } : {}) });
      // Another team has it now, and its asker has nothing to do: one mail for each would be a flood when a team sends on many at once (VAN-3155 point 6).
      const sentOn = a.data.type === 'noted' && appended.some((x) => x.after.id === a.after.id && x.data.type === 'rekinded' && x.data.workspaceId !== undefined);
      deliveries.push(...(await sendNotices(ctx, a.after, sentOn ? notices.map((n) => (n.kind === 'request' ? { ...n, news: true as const } : n)) : notices)));
      const asked = a.data.type === 'moved' && a.after.class === 'done' && a.before?.class !== 'done' ? await askedFor(ctx.db, a.after) : [];
      if (asked.length) deliveries.push(...(await sendNotices(ctx, a.after, shippedNotices(a.after, asked, (await quietSpaces(ctx.db, [a.after.workspaceId])).size > 0).map((n) => ({ ...n, to: n.to.filter((u) => u !== by.userId) })))));
    }
    // The clock of a request turns on what just happened to it, so its next moment is set again (VAN-3155 point 16).
    for (const id of new Set(appended.map((a) => a.after.id))) {
      const mine = appended.filter((a) => a.after.id === id);
      await targetsWritten(ctx, mine[0]!.before, mine.at(-1)!.after);
      await followWritten(ctx, mine.at(-1)!.after);
      // A word on a closed request may open it again, when it was closed because nobody answered.
      const last = mine.at(-1)!;
      if (last.after.class === 'done' && mine.some((a) => outsideWord(a.after, { data: a.data, actorId: (a.actor ?? actor).userId }))) await queueQuiet(ctx.db, last.after.orgId);
    }
  } catch (err) {
    ctx.log.error('item.notices.failed', { error: err as Error, events: appended.length });
  }
  return deliveries;
}

interface NamedRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly key: string;
  readonly title: string;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly holders: string[];
  readonly watchers: string[];
}

const ownerOfRow = (r: Pick<NamedRow, 'owner_kind' | 'owner_id'>): ItemState['owner'] => (r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null);

/**
 * The daily due pass for one organization: what became due soon or overdue
 * after `since` and by `today`, each told to its owner, holders, and
 * watchers once per due date. Answers how many items it found.
 */
export async function duePass(ctx: AppContext, orgId: string, since: string, today = dayOf()): Promise<number> {
  const found = await newlyDue(ctx.db, orgId, since, { today, soonDays: ctx.config.DUE_SOON_DAYS });
  for (const d of found) {
    const teams = await teamPeople(ctx.db, d.owner?.kind === 'team' ? [d.owner.id] : []);
    const notice = dueNotice({ id: d.id, key: d.key, title: d.title, owner: d.owner, holders: d.holders, watchers: d.watchers }, d.status, d.due, teams);
    // When a request is due is its team's to know, and its public view never says it.
    const def = (await kindById(ctx.db, d.kindId))?.definition;
    const whole = def ? await wholeAmong(ctx.db, def, d, notice.to) : new Set(notice.to);
    await sendNotices(ctx, { orgId, workspaceId: d.workspaceId, key: d.key }, [{ ...notice, to: notice.to.filter((u) => whole.has(u)) }]);
  }
  ctx.log.info('item.due.pass', { orgId, since, today, found: found.length });
  return found.length;
}

/** The day the due pass last ran for an organization, or yesterday when it never did. */
export async function lastDuePass(db: Db, orgId: string, today = dayOf()): Promise<string> {
  const row = await maybe<{ day: string | null }>(db, "select max(payload ->> 'day') as day from job_history where org_id = $1 and kind = 'due-notices' and state = 'done'", [orgId]);
  return row?.day && row.day < today ? row.day : addDays(today, -1);
}

/** What a notice says of how a run stopped before it finished (VAN-3080). */
const STOPPED_TEXT: Record<'exited' | 'lost' | 'lapsed', (by: string, at: string) => string> = {
  exited: (by, at) => `${by} closed at ${at} before it finished.`,
  lost: (by, at) => `${by} stopped responding at ${at} before it finished.`,
  lapsed: (by, at) => `${by} stopped at ${at} before it finished.`,
};

/**
 * Tells the claim's person, the owner, and the watchers that a run stopped
 * before it finished, once per run and end: the pass that ends a lost or
 * lapsed claim, and a session that exited with work open, send it as it
 * happens.
 */
export async function noticeUnfinished(ctx: AppContext, s: Pick<ItemState, 'id' | 'orgId' | 'workspaceId' | 'key' | 'title' | 'kindId' | 'owner' | 'watchers'>, claim: NonNullable<ItemState['claim']>, how: 'exited' | 'lost' | 'lapsed', at: string): Promise<void> {
  try {
    const teams = await teamPeople(ctx.db, s.owner?.kind === 'team' ? [s.owner.id] : []);
    const agent = claim.agentId ? await saysAgent(ctx.db, s.orgId, { agent: claim.agentId, run: claim.run, user: claim.userId }, undefined) : undefined;
    const def = (await kindById(ctx.db, s.kindId))?.definition;
    const people = [...new Set([claim.userId, ...ownerPeople(s.owner, teams), ...s.watchers])];
    // A run is its team's to know of.
    const whole = def ? await wholeAmong(ctx.db, def, s, people) : new Set(people);
    const notice: Notice = {
      kind: 'lapsed',
      to: people.filter((u) => whole.has(u)),
      title: `An agent stopped on ${s.key}: ${clip(s.title, 120)}`,
      text: `${STOPPED_TEXT[how](agent ?? 'The agent', clockOf(at))} Its agent can pick it up again soon; if not, another one will.`,
      once: `lapsed:${s.id}:${claim.run}:${claim.until}`,
    };
    await sendNotices(ctx, s, [notice]);
  } catch (err) {
    ctx.log.error('item.unfinished.notice.failed', { error: err as Error, item: s.key });
  }
}

/** The work a request became that is done, by title, as its public view names it: what whoever follows it is told shipped (VAN-3155). */
async function shippedFor(db: Db, item: Pick<ItemState, 'id' | 'links' | 'askerId' | 'askers'>): Promise<string[]> {
  const proof = await readProof(db, item, true);
  const done = proof.items.filter((i) => i.class === 'done');
  // A title is its team's words, and nobody outside reads those before a person sends them (VAN-3163).
  if (done.length && (await outsideAsks(db, item))) return ['work the team did for it'];
  const rows = new Map((await db.query<{ key: string; title: string; workspace_id: string }>('select key, title, workspace_id from items where key = any($1::text[])', [done.filter((i) => !i.ticket).map((i) => i.key)])).map((r) => [r.key, r]));
  const quiet = await quietSpaces(db, [...rows.values()].map((r) => r.workspace_id));
  const named = done.flatMap((i) => (i.ticket ? [i.key] : rows.has(i.key) && !quiet.has(rows.get(i.key)!.workspace_id) ? [clip(rows.get(i.key)!.title, 80)] : []));
  return named.length === done.length ? named : [...named, 'work in a space of its own'];
}

/** The requests an item is the work of, that are told of it apart: not one set aside, and not one its proof resolved, whose resolve says what shipped (VAN-3155). */
async function askedFor(db: Db, item: Pick<ItemState, 'id' | 'links'>): Promise<FollowedRequest[]> {
  const rows = await db.query<{ id: string; key: string; title: string; kind_id: string; workspace_id: string; asker_id: string | null; askers: string[]; watchers: string[]; state: string }>(
    `select r.id, r.key, r.title, r.asker_id, r.askers, r.kind_id, r.workspace_id, r.watchers, r.state
       from items r join item_kinds k on k.id = r.kind_id
      where k.root = 'request' and r.class <> 'parked' and (r.id = any($2::text[]) or r.id in (select l.item_id from item_links l where l.rel = 'proof' and l.target = $1))
        and not (r.class = 'done' and coalesce((select e.actor_kind from item_events e where e.item_id = r.id and e.type = 'moved' order by e.position desc limit 1), '') = 'system')
      order by r.key`,
    [item.id, item.links.filter((l) => l.rel === 'came-from').map((l) => l.target)],
  );
  const out: FollowedRequest[] = [];
  for (const r of rows) {
    const def = (await kindById(db, r.kind_id))?.definition;
    if (def) out.push({ id: r.id, key: r.key, workspaceId: r.workspace_id, title: r.title, watchers: r.watchers, waits: waitsOnWork(def, r.state), ...((await outsideAsks(db, { askerId: r.asker_id, askers: r.askers })) ? { quiet: true as const } : {}) });
  }
  return out;
}

/** The person who made the newest move into a state: themselves, or the person their agent acted for. */
async function deciderOf(db: Db, itemId: string, state: string): Promise<string | undefined> {
  const row = await maybe<{ actor_id: string | null }>(db, "select actor_id from item_events where item_id = $1 and type = 'moved' and data ->> 'to' = $2 order by position desc limit 1", [itemId, state]);
  return row?.actor_id ?? undefined;
}
