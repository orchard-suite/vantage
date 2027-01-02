/**
 * Telling whoever works a request that a target of it runs out (VAN-3155
 * point 16): once when a quarter of the time is left, and once when it has
 * passed. Nothing of a target is kept, so one delayed job stands for each
 * open request, at its next such moment. When it fires it works the targets
 * out again, tells only what came due since it was set, and sets the next.
 * Only a moment still to come is ever set, so a target a team names today
 * tells nobody about yesterday.
 */
import { hubMeter } from '../metrics.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { clockOf } from '../day.ts';
import { HOUR_MS, workingText } from '../time/working.ts';
import { managersOf } from '../service-desk/hand.ts';
import { wayOf } from '../service-desk/playbook/answers.ts';
import { keepsDesk } from '../service-desk/roster.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { enqueueSooner } from '../worker/jobs.ts';
import { kindById, rootOf } from './kinds.ts';
import { clip, ownerPeople, type Notice } from './notices.ts';
import { sendNotices, teamPeople } from './notify-items.ts';
import { wholeAmong } from './public-notices.ts';
import type { ItemState } from './state.ts';
import { stateById } from './state-read.ts';
import { promising, requestTargets, TARGET_WORDS, type RequestTargets, type Target } from './targets.ts';

/** A moment of a target its team is told of. */
interface Moment {
  readonly at: number;
  readonly how: 'soon' | 'passed';
  readonly target: Target;
}

const momentsOf = (t: RequestTargets): Moment[] =>
  t.closed ? [] : t.targets.filter((x) => x.ended === undefined).flatMap((target) => [...(target.soon !== undefined ? [{ at: target.soon, how: 'soon' as const, target }] : []), ...(target.due !== undefined ? [{ at: target.due, how: 'passed' as const, target }] : [])]);

/** Sets the job for the next moment still to come, or brings the one that waits forward to it. */
async function setNext(db: Db, orgId: string, itemId: string, t: RequestTargets, now: number): Promise<void> {
  const next = momentsOf(t).map((m) => m.at).filter((at) => at > now).sort((a, b) => a - b)[0];
  if (next === undefined) return;
  await enqueueSooner(db, { orgId, kind: 'target-notice', payload: { item: itemId, since: new Date(now).toISOString() }, runAt: new Date(next), dedupeKey: `target:${itemId}` });
}

const count = (target: Target, outcome: 'met' | 'missed'): void =>
  hubMeter().createCounter('vantage.request.targets', { description: 'Targets on requests that were met or missed, by `target` (answer, resolve) and `outcome`. One is missed the moment its time passes, and met when it ends inside it.' }).add(1, { target: target.what, outcome });

/** After writes on an item: its next moment is set again, and a target one of them ended in time is counted. */
export async function targetsWritten(ctx: AppContext, before: ItemState | undefined, after: ItemState): Promise<void> {
  if (!after.askerId || !(await promising(ctx.db, [after.workspaceId])).size) return;
  const now = Date.now();
  const t = (await requestTargets(ctx.db, after.orgId, [after.id], now)).get(after.id);
  if (!t) return;
  const since = before ? Date.parse(before.updatedAt) : 0;
  for (const x of t.targets) if (x.state === 'met' && x.ended !== undefined && x.ended > since) count(x, 'met');
  await setNext(ctx.db, after.orgId, after.id, t, now);
}

/** Runs one job: a request's moment, or with no item, every open request's next one in a space or the organization. Answers how many were told or set. */
export async function targetNotice(ctx: AppContext, orgId: string, payload: Readonly<Record<string, unknown>>): Promise<number> {
  const now = Date.now();
  const { item, workspace } = payload;
  if (typeof item === 'string') return tellOne(ctx, item, Date.parse(String(payload['since'])), now);
  const rows = await ctx.db.query<{ id: string; workspace_id: string }>("select id, workspace_id from items where org_id = $1 and asker_id is not null and class not in ('done', 'parked') and ($2::text is null or workspace_id = $2) order by id", [orgId, typeof workspace === 'string' ? workspace : null]);
  const spaces = await promising(ctx.db, rows.map((r) => r.workspace_id));
  const all = await requestTargets(ctx.db, orgId, rows.filter((r) => spaces.has(r.workspace_id)).map((r) => r.id), now);
  for (const [id, t] of all) await setNext(ctx.db, orgId, id, t, now);
  return all.size;
}

async function tellOne(ctx: AppContext, itemId: string, since: number, now: number): Promise<number> {
  const s = await stateById(ctx.db, itemId);
  if (!s) return 0;
  const t = (await requestTargets(ctx.db, s.orgId, [itemId], now)).get(itemId);
  if (!t) return 0;
  const came = momentsOf(t).filter((m) => m.at > since && m.at <= now);
  // A target whose time is up says so alone.
  const told = came.filter((m) => m.how === 'passed' || !came.some((o) => o.how === 'passed' && o.target.what === m.target.what));
  if (told.length) {
    const [to, managers] = await Promise.all([workers(ctx, s), managersTold(ctx, s)]);
    await Promise.all(await sendNotices(ctx, s, told.map((m) => noticeFor(s, t, m, [...new Set([...to, ...managers(m.how)])]))));
    for (const m of told) if (m.how === 'passed') count(m.target, 'missed');
  }
  await setNext(ctx.db, s.orgId, itemId, t, now);
  return told.length;
}

/** Whoever works a request: its owner, its holders, and its run's person; its space's owner while nobody does. When it is owed is its team's to know. */
async function workers(ctx: AppContext, s: ItemState): Promise<string[]> {
  const teams = await teamPeople(ctx.db, s.owner?.kind === 'team' ? [s.owner.id] : []);
  const named = [...new Set([...ownerPeople(s.owner, teams), ...s.holders, ...(s.claim ? [s.claim.userId] : [])])];
  const def = (await kindById(ctx.db, s.kindId))?.definition;
  const whole = def && rootOf(def) === 'request' ? await wholeAmong(ctx.db, def, s, named) : new Set(named);
  const to = named.filter((u) => whole.has(u));
  if (to.length) return to;
  const owner = (await workspaceById(ctx.db, s.workspaceId))?.owner_user_id;
  return owner ? [owner] : [];
}

/** The managers of a request's service desk who hear of a moment of its target, as the desk's Playbook says. */
async function managersTold(ctx: AppContext, s: ItemState): Promise<(how: Moment['how']) => readonly string[]> {
  if (!(await keepsDesk(ctx.db, s.orgId, s.workspaceId))) return () => [];
  const [{ rules }, ids] = await Promise.all([wayOf(ctx.db, s.orgId, s.workspaceId), managersOf(ctx.db, s.workspaceId)]);
  return (how) => (rules.tells === 'soon' || (rules.tells === 'late' && how === 'passed') ? ids : []);
}

function noticeFor(s: ItemState, t: RequestTargets, m: Moment, to: readonly string[]): Notice {
  const what = TARGET_WORDS[m.target.what];
  const promised = workingText(m.target.hours * HOUR_MS, t.dayHours);
  const title = clip(s.title, 120);
  return {
    kind: 'target',
    to,
    title: m.how === 'soon' ? `Time runs out to ${m.target.what} ${s.key}: ${title}` : `${s.key} is late for its ${what}: ${title}`,
    text: m.how === 'soon' ? `${t.lane} is promised a ${what} in ${promised} of working time. ${workingText(m.target.left, t.dayHours)} is left, until ${clockOf(m.target.due ?? m.at)}.` : `${t.lane} is promised a ${what} in ${promised} of working time. That passed at ${clockOf(m.at)}.`,
    once: `target:${s.id}:${m.target.what}:${m.target.hours}:${m.how}`,
  };
}
