/**
 * Notifications per workspace: drift found, a review changed something, a
 * publication failed, a person mentioned, and what an item tells the people
 * it names (VAN-6001). Every notification is stored
 * here, so a workspace reads its own history, and is then sent to Dispatch
 * as one event when the hub has DISPATCH_URL and DISPATCH_TOKEN. Dispatch
 * owns delivery: email, Teams, people, groups, and escalation chains.
 *
 * Each kind reaches a person on one channel (VAN-6003): email, through
 * Dispatch; the inbox alone, stored and never sent; or off. Email starts
 * only for a request's steps (VAN-3155) and what an admin must handle
 * (VAN-6007). A person changes any kind's channel in their
 * Notifications settings. A workspace addresses its own notifications with `to`
 * (people by email, groups and chains by slug), and by default sends only
 * the kinds that start on email; every event also carries the label
 * `workspace`, so a Dispatch subscription can take them without a `to`.
 *
 * A job's run (VAN-6006) reaches people in the hub alone: every notice a
 * call of a run this hub fired causes is stored for the inbox and never
 * emailed, unless its person picked email for the `job` kind, and a
 * workspace's own notice it causes is never sent to Dispatch. A step of a
 * request reaches whoever follows it all the same: they asked, and the run
 * works for its own person.
 */
import { noticeReach, withinReach } from './reach.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { ITEM_NOTICE_KINDS } from '../tracking/notice-kinds.ts';
import { inService } from '../in-service.ts';
import { displayNames } from '../auth/people.ts';
import { namesIn } from '../auth/address.ts';
import { currentCaller } from '../audit.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { asEvent, type NoticeAsk } from './ask.ts';
import { mailOf } from '../tracking/space-mail.ts';
import { mintReply, takesAnswers, type Replies } from './reply-token.ts';

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** Who Dispatch tells: a person by email, or one of Dispatch's groups or escalation chains by slug. */
export const TargetSchema = z.union([
  z.object({ person: z.string().email() }).strict(),
  z.object({ group: z.string().regex(SLUG) }).strict(),
  z.object({ chain: z.string().regex(SLUG) }).strict(),
]);

export type Target = z.output<typeof TargetSchema>;

/** Every kind of notification: a workspace's own, then an item's. */
export const NOTIFICATION_KINDS = ['drift', 'review', 'publication-failed', 'status', 'job', 'rule', ...ITEM_NOTICE_KINDS, 'bundle', 'bundle-ask', 'numbers', 'token', 'tools', 'voice', 'security'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Each kind in the words the Notifications settings show a person choosing what they hear. */
export const KIND_WORDS: Readonly<Record<NotificationKind, string>> = {
  drift: 'A diagram no longer matches what is real',
  review: 'A space review changed something',
  'publication-failed': 'Something failed to publish',
  status: 'A status update you follow is out',
  job: 'A job of yours finished, with its report',
  rule: 'A rule of a space tells you something, or one you lead stopped',
  mention: 'Someone mentions you',
  note: 'Someone writes a note on something you follow, or answers or settles yours',
  assigned: 'You are given an item',
  delegated: 'An item is handed to your agents',
  waiting: 'An item needs you',
  question: 'Someone asks you a question',
  answered: 'Your question is answered',
  'due-soon': 'An item you follow is due soon',
  overdue: 'An item you follow is late',
  lapsed: 'An agent stopped before it finished',
  refused: 'An agent tried something it needs your OK for',
  insight: 'Vantage noticed something in your area',
  proof: 'An item you follow shipped or reopened',
  ended: 'Work you started ended',
  request: 'A request you asked for, follow, or work on moves or gets a reply',
  target: 'A request you work runs out of time, or is late',
  bundle: 'A bundle you follow changed',
  'bundle-ask': 'Someone asks to read a bundle you steward',
  numbers: 'The numbers of your service desks, each month once you ask for them',
  token: 'An admin gives a token of yours an end date',
  tools: "A new version of a tool switched on for everyone waits for your yes",
  security: 'Someone may be trying to get in',
  voice: 'Sprout studied how you write, or how your team does, and has something to show',
};

/** Where a kind reaches a person: email (and the inbox), the inbox alone, or nowhere. */
export const CHANNELS = ['email', 'inbox', 'off'] as const;
export type Channel = (typeof CHANNELS)[number];

/**
 * Each kind's channel until a person changes it (VAN-6003, VAN-6007). Email
 * is for a step of a request, whose asker may never open the hub
 * (VAN-3155), and for what an admin must handle and has no other place a person looks:
 * a failed publication, a request to read a bundle they steward, a new
 * version of a switched tool that waits for their yes, and a sign that
 * someone may be trying to get in. Every
 * other kind, an ask included, starts in the inbox, where the Desk already
 * shows what waits on the person. Drift is already on the diagram, so it
 * starts off. Any kind is one pick away from email.
 */
export const DEFAULT_CHANNEL: Readonly<Record<NotificationKind, Channel>> = {
  drift: 'off',
  review: 'inbox',
  'publication-failed': 'email',
  status: 'inbox',
  job: 'inbox',
  rule: 'inbox',
  mention: 'inbox',
  note: 'inbox',
  assigned: 'inbox',
  delegated: 'inbox',
  waiting: 'inbox',
  question: 'inbox',
  answered: 'inbox',
  'due-soon': 'inbox',
  overdue: 'inbox',
  lapsed: 'inbox',
  refused: 'inbox',
  insight: 'inbox',
  proof: 'inbox',
  ended: 'inbox',
  request: 'email',
  target: 'inbox',
  bundle: 'inbox',
  'bundle-ask': 'email',
  numbers: 'inbox',
  token: 'inbox',
  tools: 'email',
  security: 'email',
  voice: 'inbox',
};

/** A person's changes from the default channels, as stored on them; a kind they never changed is absent. */
export type ChannelPicks = Partial<Record<NotificationKind, Channel>>;

/** The channel a kind reaches a person on: their pick when they made one, else the kind's default. */
const channelOf = (picks: ChannelPicks | null, kind: NotificationKind): Channel => picks?.[kind] ?? DEFAULT_CHANNEL[kind];

/**
 * The job run a notice comes from (VAN-6006): the call's own run, when
 * the call names its install as its background kind and this hub fired
 * that run. Undefined for every other call, and outside a call.
 */
async function jobRunOf(ctx: AppContext, orgId: string): Promise<string | undefined> {
  const c = currentCaller();
  if (!c?.run || c.background?.kind !== 'routine') return undefined;
  return (await maybe<{ run: string }>(ctx.db, 'select run from job_fires where org_id = $1 and run = $2', [orgId, c.run]))?.run;
}

/** Whether a workspace's own list of kinds says what it emails: not of a request's steps, which its asker was promised and turns down alone (VAN-3155). */
export const spaceGoverns = (kind: NotificationKind): boolean => kind !== 'request';

/** Whether a workspace sends a kind to Dispatch: the kinds it names, or by default the kinds that start on email. */
const workspaceSends = (settings: NotificationSettings, kind: NotificationKind): boolean => (settings.kinds ? settings.kinds.includes(kind) : DEFAULT_CHANNEL[kind] === 'email');

export const NotificationSettingsSchema = z
  .object({
    /** Who the workspace's notifications go to; empty leaves routing to Dispatch's subscriptions. */
    to: z.array(TargetSchema).max(20).optional(),
    /** Kinds this workspace sends; by default the kinds whose channel starts at email. */
    kinds: z.array(z.enum(NOTIFICATION_KINDS)).optional(),
  })
  .strict();

export type NotificationSettings = z.output<typeof NotificationSettingsSchema>;

export interface Notification {
  readonly orgId: string;
  /** The workspace it is about; none for a bundle's notice, which spans workspaces (VAN-3049). */
  readonly workspaceId: string | null;
  readonly kind: NotificationKind;
  readonly title: string;
  readonly body: string;
  readonly link?: string;
  /** The item a notice is about, by key, as a label Dispatch can route on. */
  readonly item?: string;
  /** The question it asks its person, drawn in full and answered from it where a channel can. */
  readonly ask?: NoticeAsk;
  /** The link that ends its person's watch of the request it is a step of, for the email alone. */
  readonly unfollow?: string;
  /** The links that answer what it asks with no sign-in, the first the one to press, for the email alone. */
  readonly says?: readonly { readonly title: string; readonly url: string }[];
  /** What an answer to it lands on: a notice of a request, which its person answers where they read it. */
  readonly replies?: Replies;
  /** The bundle a notice is about, by slug, as a label Dispatch can route on. */
  readonly bundle?: string;
}

/** A workspace's own notice, for its list: always about one workspace. */
export interface WorkspaceNotification extends Notification {
  readonly workspaceId: string;
}

export interface Delivery {
  readonly channel: 'dispatch';
  readonly ok: boolean;
  readonly detail: string;
}

export interface NotificationRow {
  readonly id: string;
  readonly workspace_id: string | null;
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
  /** Where the space takes mail, so what its notices are answered at is its own. */
  readonly mail?: string;
  readonly settings: NotificationSettings;
}

async function workspaceNotifying(ctx: AppContext, workspaceId: string | null): Promise<WorkspaceNotifying> {
  if (workspaceId === null) return { slug: '', settings: {} };
  const row = await workspaceById(ctx.db, workspaceId);
  const parsed = NotificationSettingsSchema.safeParse(row?.settings['notifications'] ?? {});
  if (!parsed.success) ctx.log.warn('notify.settings.invalid', { workspaceId, issues: parsed.error.issues.length });
  const mail = mailOf(ctx, row?.settings);
  return { slug: row?.slug ?? '', ...(mail ? { mail } : {}), settings: parsed.success ? parsed.data : {} };
}

/** Dispatch's event kind for a notification: vantage.drift, vantage.item.overdue. */
const eventKind = (k: NotificationKind): string => ((ITEM_NOTICE_KINDS as readonly string[]).includes(k) && k !== 'mention' && k !== 'note' ? `vantage.item.${k.replace('-', '_')}` : `vantage.${k.replace('-', '_')}`);
const WARNING: readonly NotificationKind[] = ['drift', 'publication-failed', 'overdue', 'target', 'lapsed', 'tools', 'security'];
const DISPATCH_TIMEOUT_MS = 10_000;

/** Posts one event to the Dispatch the hub is joined to. */
export const postEvent = (ctx: AppContext, event: Record<string, unknown>): Promise<Response> => ctx.fetch(`${ctx.config.DISPATCH_URL}/v1/events`, { method: 'POST', headers: { authorization: `Bearer ${ctx.config.DISPATCH_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(event), signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS) });

/** One event to Dispatch; a refusal or failure is the delivery's outcome, never thrown. */
async function dispatch(ctx: AppContext, log: Logger, id: string, n: Notification, { slug: workspace, mail: address }: WorkspaceNotifying, to: readonly Target[], outside = false): Promise<Delivery> {
  const { DISPATCH_URL: base, DISPATCH_TOKEN: token } = ctx.config;
  if (!base || !token) return { channel: 'dispatch', ok: false, detail: 'no Dispatch configured' };
  // A notice names people by address; the message a person reads names them as they go by.
  const known = await displayNames(ctx.db, n.orgId).catch((err: unknown) => {
    log.warn('notify.dispatch.names_failed', { id, error: (err as Error).message });
    return new Map<string, string>();
  });
  const said = (text: string): string => namesIn(text, (a) => known.get(a.toLowerCase()) ?? a);
  const plain = {
    kind: eventKind(n.kind),
    key: id,
    title: said(n.title),
    text: said(n.body),
    severity: WARNING.includes(n.kind) ? 'warning' : 'info',
    // Someone outside opens nothing of the hub: they answer by mail, or by a link that needs no sign-in.
    ...(outside ? (n.says?.length ? { links: n.says } : {}) : n.link ? { links: [...(n.says ?? []), { title: 'Open in Vantage', url: n.link }, ...(n.unfollow ? [{ title: 'Stop hearing about this request', url: n.unfollow }] : [])] } : {}),
    labels: { ...(workspace ? { workspace } : {}), ...(n.item ? { item: n.item } : {}), ...(n.bundle ? { bundle: n.bundle } : {}) },
    ...(to.length > 0 ? { to } : {}),
  };
  try {
    const reply = n.replies && takesAnswers(ctx.config) ? { reply: { token: await mintReply(ctx.db, id, n.replies), ...(address ? { address } : {}) } } : {};
    const whole = { ...plain, ...(n.ask ? asEvent(n.title, outside ? { ...n.ask, acts: [] } : n.ask, said) : {}), ...reply };
    let res = await postEvent(ctx, whole);
    // A Dispatch that cannot draw the question, or take an answer, still brings its news: the link opens its card.
    if ((n.ask || 'reply' in whole) && res.status === 400) {
      log.warn('notify.dispatch.undrawn', { id, status: res.status });
      res = await postEvent(ctx, plain);
    }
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

/**
 * Stores the notification and, for a kind the workspace sends, sends it to Dispatch, addressed to the workspace's `to`; a failure is recorded, never thrown.
 * While the organization names who its notices reach (VAN-6004), only the people of `to` on that list are told, never a group or a chain, and a list that leaves no one sends nothing.
 */
export async function notify(ctx: AppContext, n: WorkspaceNotification): Promise<NotificationRow> {
  const log = ctx.log.child({ workspaceId: n.workspaceId, kind: n.kind });
  const ws = await workspaceNotifying(ctx, n.workspaceId);
  const wanted = workspaceSends(ws.settings, n.kind);
  const reach = await noticeReach(ctx.db, n.orgId);
  const all = ws.settings.to ?? [];
  const to: readonly Target[] = reach ? (await withinReach(ctx.db, n.orgId, reach, all.flatMap((t) => ('person' in t ? [t.person] : [])))).map((person) => ({ person })) : all;
  const job = await jobRunOf(ctx, n.orgId);
  const send = wanted && !job && Boolean(ctx.config.DISPATCH_URL) && (!reach || to.length > 0);
  log.info('notify.start', { title: n.title, to: to.length, heldBack: all.length - to.length, limited: Boolean(reach), wanted, dispatch: Boolean(ctx.config.DISPATCH_URL), ...(job ? { job } : {}) });
  const id = randomId();
  const text = n.link ? `${n.body}\n\n${n.link}` : n.body;
  await ctx.db.query('insert into notifications (id, org_id, workspace_id, kind, title, body) values ($1, $2, $3, $4, $5, $6)', [id, n.orgId, n.workspaceId, n.kind, n.title, text]);
  if (send) await record(ctx, id, await dispatch(ctx, log, id, n, ws, to));
  log.info('notify.end', { id, sent: send });
  return (await maybe<NotificationRow>(ctx.db, `select ${COLUMNS} from notifications where id = $1`, [id]))!;
}

const COLUMNS = 'id, workspace_id, user_id, kind, title, body, delivered, created_at';

export interface PersonNotification extends Notification {
  /** The one person told. */
  readonly userId: string;
  /** A notice sent once per thing it is about: a second with the same key for the same person is not stored or sent. */
  readonly once?: string;
  /** An admin asked for it to reach someone who has not signed in yet; the hub's own notices never do (VAN-3024). */
  readonly invite?: true;
  /** It asks nothing and answers nothing, so it stands in the inbox and no email goes, whatever its kind; someone who never signed in has no inbox, and is mailed. */
  readonly news?: true;
  /** It answers a mail its person sent just now, so it goes back by mail whatever they hear by, signed in or not (VAN-3155). */
  readonly answers?: true;
}

export interface PersonNotified {
  /** The stored notification; null when the person turned this kind off, or it was sent once already. */
  readonly row: NotificationRow | null;
  /** Settles when Dispatch took the event or refused it, and its outcome is stored on the row; never rejects. */
  readonly delivery: Promise<void>;
}

/**
 * Stores a notification for one person at once, for their inbox, and when
 * the kind reaches them by email sends it to Dispatch, addressed to their
 * own email, in the background, so the request that caused it never waits
 * on Dispatch. No address means nothing is sent.
 */
export async function notifyPerson(ctx: AppContext, n: PersonNotification): Promise<PersonNotified> {
  const log = ctx.log.child({ workspaceId: n.workspaceId, kind: n.kind, userId: n.userId });
  // A pending person (VAN-3024) has not signed in, so the hub does not write to them yet, save of a request they follow (VAN-3155).
  const person = await maybe<{ email: string | null; notify: ChannelPicks | null; outside: boolean; waits: boolean }>(ctx.db, 'select email, notify, outside, pending_since is not null as waits from users where id = $1 and disabled_at is null and (pending_since is null or $2)', [n.userId, n.invite === true || n.answers === true || n.unfollow !== undefined]);
  const picked = !person ? 'off' : n.answers ? 'email' : channelOf(person.notify, n.kind);
  if (!person || picked === 'off') {
    log.info('notify.person.skipped', { reason: person ? 'kind turned off' : 'no such person, or not signed in yet' });
    return { row: null, delivery: Promise.resolve() };
  }
  // While the organization names who its notices reach, anyone else hears nothing, in the inbox or by email (VAN-6004).
  const reach = await noticeReach(ctx.db, n.orgId);
  if (reach && !reach.has(n.userId)) {
    log.info('notify.person.skipped', { reason: "not on the organization's notice list" });
    return { row: null, delivery: Promise.resolve() };
  }
  // A job's run reaches its people by email only when they asked for job email (VAN-6006); whoever follows a request hears its steps whoever makes them (VAN-3155).
  const job = n.kind === 'job' || n.unfollow ? undefined : await jobRunOf(ctx, n.orgId);
  const channel = picked === 'email' && ((n.news && !person.waits) || (job && channelOf(person.notify, 'job') !== 'email')) ? 'inbox' : picked;
  const ws = await workspaceNotifying(ctx, n.workspaceId);
  const wanted = channel === 'email' && (!spaceGoverns(n.kind) || ws.settings.kinds === undefined || ws.settings.kinds.includes(n.kind));
  const address = wanted && ctx.config.DISPATCH_URL && person.email ? person.email : undefined;
  const text = n.link ? `${n.body}\n\n${n.link}` : n.body;
  const id = randomId();
  const stored = await ctx.db.query<{ id: string }>('insert into notifications (id, org_id, workspace_id, user_id, kind, title, body, once_key) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing returning id', [id, n.orgId, n.workspaceId, n.userId, n.kind, n.title, text, n.once ?? null]);
  if (!stored.length) {
    log.info('notify.person.skipped', { reason: 'sent once already', once: n.once });
    return { row: null, delivery: Promise.resolve() };
  }
  log.info('notify.person', { id, channel, ...(job ? { job, picked } : {}), send: Boolean(address), wanted, hasAddress: Boolean(person.email) });
  const row = (await maybe<NotificationRow>(ctx.db, `select ${COLUMNS} from notifications where id = $1`, [id]))!;
  const delivery = address
    ? dispatch(ctx, log, id, n, ws, [{ person: address }], person.outside)
        .then(async (d) => {
          await record(ctx, id, d);
          if (n.kind === 'request') ctx.metrics.requestNotices.add(1, { outcome: d.ok ? 'sent' : 'failed' });
          log.info('notify.person.end', { id, ok: d.ok });
        })
        .catch((err: unknown) => log.warn('notify.person.failed', { id, error: (err as Error).message }))
    : Promise.resolve();
  return { row, delivery };
}

/** Every kind's channel for a person: their picks over the defaults. */
export async function channels(ctx: AppContext, userId: string): Promise<Record<NotificationKind, Channel>> {
  const row = await maybe<{ notify: ChannelPicks | null }>(ctx.db, 'select notify from users where id = $1', [userId]);
  return Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, channelOf(row?.notify ?? null, k)])) as Record<NotificationKind, Channel>;
}

/**
 * Changes the channels of the kinds named and answers every kind's. Only a
 * channel that differs from its kind's default is stored, so a person who
 * changed nothing follows the defaults as they change.
 */
export async function setChannels(ctx: AppContext, userId: string, picks: ChannelPicks): Promise<Record<NotificationKind, Channel>> {
  const merged = { ...(await channels(ctx, userId)), ...picks };
  const stored = Object.fromEntries(NOTIFICATION_KINDS.filter((k) => merged[k] !== DEFAULT_CHANNEL[k]).map((k) => [k, merged[k]]));
  await ctx.db.query('update users set notify = $2 where id = $1', [userId, Object.keys(stored).length ? JSON.stringify(stored) : null]);
  return merged;
}

/**
 * Tells each of these people who has not turned the kind off, each alone,
 * and answers their deliveries, which never reject.
 */
export async function notifyHearers(ctx: AppContext, n: Notification, userIds: readonly string[]): Promise<Promise<void>[]> {
  if (!userIds.length) return [];
  const people = await ctx.db.query<{ id: string; notify: ChannelPicks | null }>('select id, notify from users where id = any($1) and disabled_at is null', [userIds]);
  const hearers = people.filter((p) => channelOf(p.notify, n.kind) !== 'off');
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
