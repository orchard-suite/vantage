/**
 * Notifications per workspace: drift found, a review changed something, a
 * publication failed, a person mentioned, and what an item tells the people
 * it names (VAN-6001). Every notification is stored
 * here, so a workspace reads its own history, and is then sent to Dispatch
 * as one event when the hub has DISPATCH_URL and DISPATCH_TOKEN. Dispatch
 * owns delivery: email, Teams, people, groups, and escalation chains.
 *
 * A workspace addresses its own notifications with `to` (people by email,
 * groups and chains by slug); every event also carries the label
 * `workspace`, so a Dispatch subscription can take them without a `to`. A
 * mention, an item's notice, and drift are addressed to one person each,
 * and only in the kinds that person hears: the kinds they picked on the
 * Account page, or until they pick, every kind but those off by default.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { ITEM_NOTICE_KINDS } from '../tracking/notices.ts';
import { inService } from '../in-service.ts';

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** Who Dispatch tells: a person by email, or one of Dispatch's groups or escalation chains by slug. */
export const TargetSchema = z.union([
  z.object({ person: z.string().email() }).strict(),
  z.object({ group: z.string().regex(SLUG) }).strict(),
  z.object({ chain: z.string().regex(SLUG) }).strict(),
]);

export type Target = z.output<typeof TargetSchema>;

/** Every kind of notification: a workspace's own, then an item's. */
export const NOTIFICATION_KINDS = ['drift', 'review', 'publication-failed', 'status', ...ITEM_NOTICE_KINDS] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Each kind in the words the Account page shows a person choosing what they hear. */
export const KIND_WORDS: Readonly<Record<NotificationKind, string>> = {
  drift: 'A diagram you can read disagrees with its sources in a new way',
  review: 'A workspace review changed something',
  'publication-failed': 'A publication failed',
  status: 'A status update you read is published',
  mention: 'Someone mentions you in a comment or a note',
  assigned: 'You are given an item to own',
  delegated: 'An item is handed to your agents',
  waiting: 'An item waits for you: a review, an approval, or a role',
  question: 'You are asked a question on an item',
  answered: 'A question you asked is answered',
  'due-soon': 'An item you own, hold, or watch is due soon',
  overdue: 'An item you own, hold, or watch is overdue',
  lapsed: "A run's claim on an item lapsed before it finished",
  refused: 'An agent tried an act your standing delegation does not let it take alone',
  insight: 'The hub found something in a scope you answer for',
  proof: "An item you own, hold, or watch moved by its proof: it shipped or reopened",
};

/** Kinds a person hears only after turning them on. Drift is already on the diagram, and would otherwise mail everyone who can read it. */
export const OFF_BY_DEFAULT: readonly NotificationKind[] = ['drift'];

/** The kinds a person hears until they pick. */
export const DEFAULT_KINDS: readonly NotificationKind[] = NOTIFICATION_KINDS.filter((k) => !OFF_BY_DEFAULT.includes(k));

/** Whether a person hears a kind: their pick when they made one, else the kinds that start on. */
const hears = (picked: readonly string[] | null, kind: NotificationKind): boolean => (picked ? picked.includes(kind) : !OFF_BY_DEFAULT.includes(kind));

export const NotificationSettingsSchema = z
  .object({
    /** Who the workspace's notifications go to; empty leaves routing to Dispatch's subscriptions. */
    to: z.array(TargetSchema).max(20).optional(),
    /** Kinds this workspace wants; default all. */
    kinds: z.array(z.enum(NOTIFICATION_KINDS)).optional(),
  })
  .strict();

export type NotificationSettings = z.output<typeof NotificationSettingsSchema>;

export interface Notification {
  readonly orgId: string;
  readonly workspaceId: string;
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly link?: string;
  /** The item a notice is about, by key, as a label Dispatch can route on. */
  readonly item?: string;
}

export interface Delivery {
  readonly channel: 'dispatch';
  readonly ok: boolean;
  readonly detail: string;
}

export interface NotificationRow {
  readonly id: string;
  readonly workspace_id: string;
  /** The one person a notification is addressed to; null for the workspace's own list. */
  readonly user_id: string | null;
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly delivered: readonly Delivery[];
  readonly created_at: Date;
}

interface WorkspaceNotifying {
  readonly slug: string;
  readonly settings: NotificationSettings;
}

async function workspaceNotifying(ctx: AppContext, workspaceId: string): Promise<WorkspaceNotifying> {
  const row = await maybe<{ slug: string; settings: Record<string, unknown> }>(ctx.db, 'select slug, settings from workspaces where id = $1', [workspaceId]);
  const parsed = NotificationSettingsSchema.safeParse(row?.settings['notifications'] ?? {});
  if (!parsed.success) ctx.log.warn('notify.settings.invalid', { workspaceId, issues: parsed.error.issues.length });
  return { slug: row?.slug ?? '', settings: parsed.success ? parsed.data : {} };
}

/** Dispatch's event kind for a notification: vantage.drift, vantage.item.overdue. */
const eventKind = (k: NotificationKind): string => ((ITEM_NOTICE_KINDS as readonly string[]).includes(k) && k !== 'mention' ? `vantage.item.${k.replace('-', '_')}` : `vantage.${k.replace('-', '_')}`);
const WARNING: readonly NotificationKind[] = ['drift', 'publication-failed', 'overdue', 'lapsed'];
const DISPATCH_TIMEOUT_MS = 10_000;

/** One event to Dispatch; a refusal or failure is the delivery's outcome, never thrown. */
async function dispatch(ctx: AppContext, log: Logger, id: string, n: Notification, workspace: string, to: readonly Target[]): Promise<Delivery> {
  const { DISPATCH_URL: base, DISPATCH_TOKEN: token } = ctx.config;
  if (!base || !token) return { channel: 'dispatch', ok: false, detail: 'no Dispatch configured' };
  const event = {
    kind: eventKind(n.kind),
    key: id,
    title: n.title,
    text: n.body,
    severity: WARNING.includes(n.kind) ? 'warning' : 'info',
    ...(n.link ? { links: [{ title: 'Open in Vantage', url: n.link }] } : {}),
    labels: { workspace, ...(n.item ? { item: n.item } : {}) },
    ...(to.length > 0 ? { to } : {}),
  };
  try {
    const res = await ctx.fetch(`${base}/v1/events`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(event), signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS) });
    const answer = (await res.json().catch(() => ({}))) as DispatchAnswer & { error?: string };
    if (!res.ok) {
      log.warn('notify.dispatch.refused', { id, status: res.status });
      return { channel: 'dispatch', ok: false, detail: `${res.status} ${answer.error ?? ''}`.trim() };
    }
    log.info('notify.dispatch', { id, status: res.status, queued: answer.queued ?? 0, messages: answer.messages ?? 0, pages: answer.pages ?? 0 });
    return { channel: 'dispatch', ok: true, detail: summary(answer) };
  } catch (err) {
    log.warn('notify.dispatch.failed', { id, error: (err as Error).message });
    return { channel: 'dispatch', ok: false, detail: (err as Error).message };
  }
}

/** What Dispatch answers for an event: channels queued, messages to people (one per person per medium), and chains started. */
interface DispatchAnswer {
  readonly queued?: number;
  readonly messages?: number;
  readonly pages?: number;
  readonly repeat?: boolean;
}

function summary(a: DispatchAnswer): string {
  if (a.repeat) return 'already sent';
  const parts = [`${a.queued ?? 0} ${a.queued === 1 ? 'channel' : 'channels'}`, `${a.messages ?? 0} ${a.messages === 1 ? 'message' : 'messages'}`];
  if (a.pages) parts.push(`${a.pages} ${a.pages === 1 ? 'chain' : 'chains'}`);
  return parts.join(', ');
}

async function record(ctx: AppContext, id: string, delivered: Delivery): Promise<void> {
  await ctx.db.query('update notifications set delivered = $2 where id = $1', [id, JSON.stringify([delivered])]);
}

/** Stores the notification and sends it to Dispatch, addressed to the workspace's `to`; a failure is recorded, never thrown. */
export async function notify(ctx: AppContext, n: Notification): Promise<NotificationRow> {
  const log = ctx.log.child({ workspaceId: n.workspaceId, kind: n.kind });
  const ws = await workspaceNotifying(ctx, n.workspaceId);
  const wanted = ws.settings.kinds === undefined || ws.settings.kinds.includes(n.kind);
  const send = wanted && Boolean(ctx.config.DISPATCH_URL);
  log.info('notify.start', { title: n.title, to: ws.settings.to?.length ?? 0, wanted, dispatch: Boolean(ctx.config.DISPATCH_URL) });
  const id = randomId();
  const text = n.link ? `${n.body}\n\n${n.link}` : n.body;
  await ctx.db.query('insert into notifications (id, org_id, workspace_id, kind, title, body) values ($1, $2, $3, $4, $5, $6)', [id, n.orgId, n.workspaceId, n.kind, n.title, text]);
  if (send) await record(ctx, id, await dispatch(ctx, log, id, n, ws.slug, ws.settings.to ?? []));
  log.info('notify.end', { id, sent: send });
  return (await maybe<NotificationRow>(ctx.db, `select ${COLUMNS} from notifications where id = $1`, [id]))!;
}

const COLUMNS = 'id, workspace_id, user_id, kind, title, body, delivered, created_at';

export interface PersonNotification extends Notification {
  /** The one person told. */
  readonly userId: string;
  /** A notice sent once per thing it is about: a second with the same key for the same person is not stored or sent. */
  readonly once?: string;
}

export interface PersonNotified {
  /** The stored notification; null when the person does not hear this kind, or it was sent once already. */
  readonly row: NotificationRow | null;
  /** Settles when Dispatch took the event or refused it, and its outcome is stored on the row; never rejects. */
  readonly delivery: Promise<void>;
}

/**
 * Stores a notification for one person at once and sends it to Dispatch,
 * addressed to their own email, in the background, so the request that
 * caused it never waits on Dispatch. No address means nothing is sent.
 */
export async function notifyPerson(ctx: AppContext, n: PersonNotification): Promise<PersonNotified> {
  const log = ctx.log.child({ workspaceId: n.workspaceId, kind: n.kind, userId: n.userId });
  // A pending person (VAN-3024) has not signed in, so the hub does not write to them yet.
  const person = await maybe<{ email: string | null; notify_kinds: string[] | null }>(ctx.db, 'select email, notify_kinds from users where id = $1 and disabled_at is null and pending_since is null', [n.userId]);
  if (!person || !hears(person.notify_kinds, n.kind)) {
    log.info('notify.person.skipped', { reason: person ? 'not a kind they hear' : 'no such person, or not signed in yet' });
    return { row: null, delivery: Promise.resolve() };
  }
  const ws = await workspaceNotifying(ctx, n.workspaceId);
  const wanted = ws.settings.kinds === undefined || ws.settings.kinds.includes(n.kind);
  const address = wanted && ctx.config.DISPATCH_URL && person.email ? person.email : undefined;
  const text = n.link ? `${n.body}\n\n${n.link}` : n.body;
  const id = randomId();
  const stored = await ctx.db.query<{ id: string }>('insert into notifications (id, org_id, workspace_id, user_id, kind, title, body, once_key) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing returning id', [id, n.orgId, n.workspaceId, n.userId, n.kind, n.title, text, n.once ?? null]);
  if (!stored.length) {
    log.info('notify.person.skipped', { reason: 'sent once already', once: n.once });
    return { row: null, delivery: Promise.resolve() };
  }
  log.info('notify.person', { id, send: Boolean(address), wanted, hasAddress: Boolean(person.email) });
  const row = (await maybe<NotificationRow>(ctx.db, `select ${COLUMNS} from notifications where id = $1`, [id]))!;
  const delivery = address
    ? dispatch(ctx, log, id, n, ws.slug, [{ person: address }])
        .then(async (d) => {
          await record(ctx, id, d);
          log.info('notify.person.end', { id, ok: d.ok });
        })
        .catch((err: unknown) => log.warn('notify.person.failed', { id, error: (err as Error).message }))
    : Promise.resolve();
  return { row, delivery };
}

/** The kinds a person hears; the kinds that start on when they never chose. */
export async function heardKinds(ctx: AppContext, userId: string): Promise<NotificationKind[]> {
  const row = await maybe<{ notify_kinds: NotificationKind[] | null }>(ctx.db, 'select notify_kinds from users where id = $1', [userId]);
  return NOTIFICATION_KINDS.filter((k) => hears(row?.notify_kinds ?? null, k));
}

/** Sets the kinds a person hears; a pick of exactly the kinds that start on is no pick, so a kind added later reaches them. */
export async function setHeardKinds(ctx: AppContext, userId: string, kinds: readonly NotificationKind[]): Promise<NotificationKind[]> {
  const set = NOTIFICATION_KINDS.filter((k) => kinds.includes(k));
  const unpicked = set.length === DEFAULT_KINDS.length && DEFAULT_KINDS.every((k) => set.includes(k));
  await ctx.db.query('update users set notify_kinds = $2 where id = $1', [userId, unpicked ? null : JSON.stringify(set)]);
  return set;
}

/**
 * Tells each of these people who hears the kind, each alone, and answers
 * their deliveries, which never reject. Only people whose pick holds the
 * kind, or who never picked and the kind starts on, are stored or sent.
 */
export async function notifyHearers(ctx: AppContext, n: Notification, userIds: readonly string[]): Promise<Promise<void>[]> {
  if (!userIds.length) return [];
  const onByDefault = !OFF_BY_DEFAULT.includes(n.kind);
  const hearers = await ctx.db.query<{ id: string }>('select id from users where id = any($1) and disabled_at is null and (notify_kinds @> $2::jsonb or (notify_kinds is null and $3))', [userIds, JSON.stringify([n.kind]), onByDefault]);
  ctx.log.info('notify.hearers', { workspaceId: n.workspaceId, kind: n.kind, people: userIds.length, hearers: hearers.length });
  const deliveries: Promise<void>[] = [];
  for (const h of hearers) deliveries.push((await notifyPerson(ctx, { ...n, userId: h.id })).delivery);
  return deliveries;
}

/** A person's own notifications, newest first. */
export async function personNotifications(ctx: AppContext, userId: string, limit = 50): Promise<NotificationRow[]> {
  return ctx.db.query<NotificationRow>(`select ${COLUMNS} from notifications where user_id = $1 and (workspace_id is null or ${inService('notifications.workspace_id')}) order by created_at desc limit $2`, [userId, Math.min(limit, 200)]);
}

/** The workspace's own list; notifications addressed to one person stay theirs. */
export async function listNotifications(ctx: AppContext, workspaceId: string, limit = 50): Promise<NotificationRow[]> {
  return ctx.db.query<NotificationRow>(`select ${COLUMNS} from notifications where workspace_id = $1 and user_id is null order by created_at desc limit $2`, [workspaceId, Math.min(limit, 500)]);
}
