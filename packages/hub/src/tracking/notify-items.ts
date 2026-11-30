/**
 * Item notices on their way out (VAN-6001). After a write commits, each of
 * its events is read by the rules in notices.ts and every notice is stored
 * for its people and handed to Dispatch, addressed to each one, through the
 * same path as a mention. Once a day the due pass finds what became due
 * soon or overdue, and a sweep every few minutes finds runs whose claim
 * lapsed before they finished. A notice about a due date or a lapse is sent
 * once per person per thing it is about, however often it is found.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { notifyPerson } from '../notify/notify.ts';
import { documentReaders } from '../mentions.ts';
import { MENTION_TOKEN } from '../comments.ts';
import { agentLabels } from '../auth/agents.ts';
import { clockOf, dayOf } from '../day.ts';
import { itemLink, workspaceSlug } from '../text/links.ts';
import { membersOf } from './gate.ts';
import { kindById } from './kinds.ts';
import { addDays, newlyDue } from './due.ts';
import { clip, dueNotice, noticesOf, ownerPeople, teamsNamed, type Notice } from './notices.ts';
import type { Actor } from './store.ts';
import type { EventData, ItemState } from './state.ts';
import { normalAddress, peopleByAddress } from '../auth/people.ts';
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
async function teamPeople(db: Db, teamIds: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!teamIds.length) return out;
  for (const r of await db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where team_id = any($1::text[])', [teamIds])) out.set(r.team_id, [...(out.get(r.team_id) ?? []), r.user_id]);
  return out;
}

/** A bare email after @ in a note, beside the `<@email>` a comment writes. */
const BARE = /(?:^|[\s(])@([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;

/** The people a note names who may read the item's workspace, by id. */
async function mentionedIn(db: Db, orgId: string, workspaceId: string, text: string): Promise<string[]> {
  const tokens = [...new Set([...[...text.matchAll(MENTION_TOKEN)].map((m) => m[1]!), ...[...text.matchAll(BARE)].map((m) => m[1]!.replace(/\.$/, ''))])];
  if (!tokens.length) return [];
  const readers = new Set((await documentReaders(db, orgId, workspaceId)).map((r) => r.id));
  const byAddress = await peopleByAddress(db, orgId, tokens);
  return [...new Set(tokens.map((t) => byAddress.get(normalAddress(t) ?? '') ?? t).filter((id) => readers.has(id)))];
}

/** "<agent> for <person>", or the person alone, as a notice names who acted. */
async function actorLabel(db: Db, actor: Actor): Promise<string> {
  if (actor.kind === 'system') return 'The hub';
  if (actor.kind === 'app' || !actor.userId) return 'An app';
  const person = (await maybe<{ label: string }>(db, 'select coalesce(email, display_name, subject) as label from users where id = $1', [actor.userId]))?.label ?? 'Someone';
  const agent = actor.agentId ? (await agentLabels(db, [actor.agentId])).get(actor.agentId) : undefined;
  return agent ? `${agent} for ${person}` : person;
}

/** Stores and sends each notice to each of its people, with the item's link. Answers the deliveries, which never reject. */
export async function sendNotices(ctx: AppContext, item: Pick<ItemState, 'orgId' | 'workspaceId' | 'key'>, notices: readonly Notice[]): Promise<Promise<void>[]> {
  if (!notices.length) return [];
  const link = itemLink(ctx, await workspaceSlug(ctx, item.workspaceId), item.key);
  const deliveries: Promise<void>[] = [];
  for (const n of notices) {
    for (const userId of n.to) {
      const sent = await notifyPerson(ctx, { orgId: item.orgId, workspaceId: item.workspaceId, userId, kind: n.kind, title: n.title, body: n.text, link, item: item.key, ...(n.once ? { once: n.once } : {}) });
      deliveries.push(sent.delivery);
    }
  }
  ctx.log.info('item.notices', { item: item.key, notices: notices.length, kinds: [...new Set(notices.map((n) => n.kind))] });
  return deliveries;
}

/**
 * Tells the people an item names about the events a write appended. It
 * runs after the write commits, and a failure here is logged and never
 * undoes the write.
 */
export async function noticeWrite(ctx: AppContext, actor: Actor, appended: readonly Appended[]): Promise<Promise<void>[]> {
  const deliveries: Promise<void>[] = [];
  try {
    const labels = new Map<Actor, string>();
    for (const a of appended) {
      const by = a.actor ?? actor;
      const label = labels.get(by) ?? labels.set(by, await actorLabel(ctx.db, by)).get(by)!;
      const kind = await kindById(ctx.db, a.after.kindId);
      if (!kind) continue;
      const def = kind.definition;
      const members = await membersOf(ctx.db, a.after.orgId, def);
      const teams = await teamPeople(ctx.db, teamsNamed(a.after, members));
      const note = a.data.type === 'noted' ? a.data.text : a.data.type === 'moved' ? (a.data.note ?? '') : '';
      const mentioned = note ? await mentionedIn(ctx.db, a.after.orgId, a.after.workspaceId, note) : [];
      const askedBy = a.data.type === 'moved' && !a.data.question ? (await maybe<{ actor_id: string | null }>(ctx.db, "select actor_id from item_events where item_id = $1 and type = 'moved' and data ? 'question' order by position desc limit 1", [a.after.id]))?.actor_id ?? null : null;
      const notices = noticesOf({ def, before: a.before, after: a.after, data: a.data, members, teams, actor: { userId: by.userId, person: by.kind === 'person', hub: by.kind === 'system', label }, askedBy, mentioned, today: dayOf(), soonDays: ctx.config.DUE_SOON_DAYS });
      deliveries.push(...(await sendNotices(ctx, a.after, notices)));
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
    await sendNotices(ctx, { orgId, workspaceId: d.workspaceId, key: d.key }, [dueNotice({ id: d.id, key: d.key, title: d.title, owner: d.owner, holders: d.holders, watchers: d.watchers }, d.status, d.due, teams)]);
  }
  ctx.log.info('item.due.pass', { orgId, since, today, found: found.length });
  return found.length;
}

/** The day the due pass last ran for an organization, or yesterday when it never did. */
export async function lastDuePass(db: Db, orgId: string, today = dayOf()): Promise<string> {
  const row = await maybe<{ day: string | null }>(db, "select max(payload ->> 'day') as day from jobs where org_id = $1 and kind = 'due-notices' and state = 'done'", [orgId]);
  return row?.day && row.day < today ? row.day : addDays(today, -1);
}

/** How far back the sweep looks for a claim that lapsed; one older than this was told already or is past telling. */
const LAPSE_LOOKBACK_HOURS = 24;

/**
 * Finds the runs whose claim lapsed before they finished (a claim still on
 * an open item, past its end) and tells the claim's person, the owner, and
 * the watchers, once per run and end. Answers how many it found.
 */
export async function lapsePass(ctx: AppContext, orgId: string): Promise<number> {
  const rows = await ctx.db.query<NamedRow & { claim_user: string; claim_agent: string | null; claim_run: string | null; claim_until: Date }>(
    `select id, org_id, workspace_id, key, title, owner_kind, owner_id, holders, watchers, claim_user, claim_agent, claim_run, claim_until from items
      where org_id = $1 and claim_user is not null and claim_until < now() and claim_until > now() - make_interval(hours => $2) and class not in ('done', 'parked') and ${inService('items.workspace_id')}
      order by claim_until limit 500`,
    [orgId, LAPSE_LOOKBACK_HOURS],
  );
  for (const r of rows) {
    const owner = ownerOfRow(r);
    const teams = await teamPeople(ctx.db, owner?.kind === 'team' ? [owner.id] : []);
    const agent = r.claim_agent ? (await agentLabels(ctx.db, [r.claim_agent])).get(r.claim_agent) : undefined;
    const until = new Date(r.claim_until).toISOString();
    const notice: Notice = {
      kind: 'lapsed',
      to: [...new Set([r.claim_user, ...ownerPeople(owner, teams), ...r.watchers])],
      title: `${r.key}: a run stopped before it finished: ${clip(r.title, 120)}`,
      text: `The claim ${agent ? `${agent} held` : 'on it'} lapsed at ${clockOf(until)} with no finish. The next run reads its handoff and its run records on the item.`,
      once: `lapsed:${r.id}:${r.claim_run ?? r.claim_user}:${until}`,
    };
    await sendNotices(ctx, { orgId: r.org_id, workspaceId: r.workspace_id, key: r.key }, [notice]);
  }
  if (rows.length) ctx.log.info('item.lapse.pass', { orgId, found: rows.length });
  return rows.length;
}
