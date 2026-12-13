/**
 * Microsoft 365 as a source of a person's day (VAN-3157 points 4 to 9),
 * read on Graph as the person through their own reads at the gate: the
 * mail that came into the inbox and went out, the meetings on their
 * calendar they did not decline, where each meeting's transcript is, and
 * the Teams calls their chats hold. A call that leaves no chat event, such
 * as one on a phone number, is not here.
 *
 * The only things kept are which meeting a join link names and which
 * transcript a meeting posted, by id and only in memory, so a meeting
 * whose transcript is ready costs no call the next minute.
 */
import type { Activity, DaySource, DayWindow, ProductCall, TranscriptState } from '../activity.ts';

export const GRAPH = 'graph.microsoft.com';
/** How long after a meeting ends Teams may still post its transcript; past it, a meeting with none was not recorded. */
export const POSTS_WITHIN_MS = 2 * 3_600_000;
/** How early before its start a meeting's transcript may begin, when people join and record early. */
const EARLY_MS = 30 * 60_000;
/** The most pages of one list a read follows, and the most chats it looks into for calls. */
const PAGES = 4;
const CHATS = 10;
const KEPT = 512;

type Address = { readonly emailAddress?: { readonly name?: string; readonly address?: string } };
interface Message {
  readonly id: string;
  readonly subject?: string;
  readonly from?: Address;
  readonly toRecipients?: readonly Address[];
  readonly receivedDateTime?: string;
  readonly sentDateTime?: string;
  readonly webLink?: string;
}
interface Event {
  readonly id: string;
  readonly subject?: string;
  readonly start?: { readonly dateTime: string };
  readonly end?: { readonly dateTime: string };
  readonly isAllDay?: boolean;
  readonly isCancelled?: boolean;
  readonly showAs?: string;
  readonly responseStatus?: { readonly response?: string };
  readonly attendees?: readonly Address[];
  readonly organizer?: Address;
  readonly isOnlineMeeting?: boolean;
  readonly onlineMeeting?: { readonly joinUrl?: string } | null;
  readonly webLink?: string;
}
interface Member {
  readonly displayName?: string;
  readonly email?: string;
  readonly userId?: string;
}
interface Chat {
  readonly id: string;
  readonly topic?: string | null;
  readonly chatType?: string;
  readonly webUrl?: string;
  readonly lastMessagePreview?: { readonly createdDateTime?: string } | null;
  readonly members?: readonly Member[];
}
interface ChatMessage {
  readonly id: string;
  readonly createdDateTime?: string;
  readonly messageType?: string;
  readonly eventDetail?: {
    readonly '@odata.type'?: string;
    readonly callDuration?: string;
    readonly callEventType?: string;
    readonly initiator?: { readonly user?: { readonly id?: string } | null };
    readonly callParticipants?: readonly { readonly participant?: { readonly user?: { readonly id?: string; readonly displayName?: string } | null } }[];
  } | null;
}
type List<T> = { readonly value?: readonly T[]; readonly '@odata.nextLink'?: string };

const nameOf = (a: Address | undefined): string => a?.emailAddress?.name || a?.emailAddress?.address || 'someone';
/** Graph's calendar times are UTC with no zone mark when no zone is asked for. */
const utc = (t: string): string => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : `${t}Z`).toISOString();

/** An ISO 8601 duration as Teams writes a call's length (PT1H2M3S), in milliseconds. */
export function durationMs(d: string | undefined): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(d ?? '');
  if (!m) return 0;
  return (((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000;
}

/** Every item of a list, following its next page a few times. */
async function all<T>(call: ProductCall, path: string, query: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let at: { path: string; query: Record<string, string> } | undefined = { path, query };
  for (let page = 0; at && page < PAGES; page++) {
    const got = await call(at.path, at.query);
    if (got.status >= 300) throw new Error(`Graph answered ${got.status} at ${at.path}`);
    const list = got.body as List<T>;
    out.push(...(list.value ?? []));
    const next = list['@odata.nextLink'] ? new URL(list['@odata.nextLink']) : undefined;
    at = next ? { path: next.pathname, query: Object.fromEntries(next.searchParams) } : undefined;
  }
  return out;
}

const iso = (d: Date): string => d.toISOString();

/** The mail that came into the inbox in the window, newest last. */
export async function mailIn(call: ProductCall, w: DayWindow): Promise<Activity[]> {
  const got = await all<Message>(call, '/v1.0/me/mailFolders/inbox/messages', { $filter: `receivedDateTime ge ${iso(w.start)} and receivedDateTime lt ${iso(w.end)}`, $select: 'id,subject,from,receivedDateTime,webLink', $orderby: 'receivedDateTime desc', $top: '100' });
  return got.filter((m) => m.receivedDateTime).map((m) => ({ id: `mail:${m.id}`, kind: 'mail-in' as const, at: utc(m.receivedDateTime!), title: m.subject || '(no subject)', who: [nameOf(m.from)], ...(m.webLink ? { href: m.webLink } : {}) }));
}

/** The mail the person sent in the window. */
export async function mailOut(call: ProductCall, w: DayWindow): Promise<Activity[]> {
  const got = await all<Message>(call, '/v1.0/me/mailFolders/sentitems/messages', { $filter: `sentDateTime ge ${iso(w.start)} and sentDateTime lt ${iso(w.end)}`, $select: 'id,subject,toRecipients,sentDateTime,webLink', $orderby: 'sentDateTime desc', $top: '100' });
  return got.filter((m) => m.sentDateTime).map((m) => ({ id: `sent:${m.id}`, kind: 'mail-out' as const, at: utc(m.sentDateTime!), title: m.subject || '(no subject)', who: (m.toRecipients ?? []).slice(0, 3).map(nameOf), people: m.toRecipients?.length ?? 0, ...(m.webLink ? { href: m.webLink } : {}) }));
}

/** Whether a calendar entry is a meeting the person sat in: timed, held, and not declined or left free. */
export const attended = (e: Event): boolean => !e.isAllDay && !e.isCancelled && e.showAs !== 'free' && e.responseStatus?.response !== 'declined' && !!e.start && !!e.end;

/** Which meeting each join link names, and the ready transcript of each sitting of it; ids only, in memory. */
const meetingOf = new Map<string, string>();
const readyOf = new Map<string, string>();
const remember = (m: Map<string, string>, k: string, v: string): void => {
  m.set(k, v);
  if (m.size > KEPT) m.delete(m.keys().next().value!);
};

/** Forgets the ids the source keeps; a test starts clean with it. */
export function forgetMeetings(): void {
  meetingOf.clear();
  readyOf.clear();
}

/**
 * Where a meeting's transcript is, and what the reader opens a ready one by; nothing when meetings are not readable.
 * Every sitting of a recurring meeting shares one online meeting, and its transcripts list holds every sitting's,
 * so a sitting's transcript is the first one Teams began between its start and the time it may still post one.
 */
export async function transcriptOf(call: ProductCall, joinUrl: string, start: string, end: string, now: number): Promise<{ state: TranscriptState; ref?: string } | undefined> {
  let meeting = meetingOf.get(joinUrl);
  if (!meeting) {
    const got = await call('/v1.0/me/onlineMeetings', { $filter: `JoinWebUrl eq '${joinUrl.replace(/'/g, "''")}'` });
    if (got.status >= 300) return undefined;
    meeting = (got.body as List<{ id: string }>).value?.[0]?.id;
    if (!meeting) return undefined;
    remember(meetingOf, joinUrl, meeting);
  }
  const sitting = `${meeting}@${start}`;
  const known = readyOf.get(sitting);
  if (known) return { state: 'ready', ref: `${meeting}/${known}` };
  if (Date.parse(end) > now) return { state: 'waiting' };
  const got = await call(`/v1.0/me/onlineMeetings/${encodeURIComponent(meeting)}/transcripts`);
  if (got.status >= 300) return undefined;
  const from = Date.parse(start) - EARLY_MS;
  const until = Date.parse(end) + POSTS_WITHIN_MS;
  const first = ((got.body as List<{ id: string; createdDateTime?: string }>).value ?? [])
    .filter((t) => {
      const at = Date.parse(t.createdDateTime ?? '');
      return at >= from && at <= until;
    })
    .sort((a, b) => Date.parse(a.createdDateTime!) - Date.parse(b.createdDateTime!))[0];
  if (first) {
    remember(readyOf, sitting, first.id);
    return { state: 'ready', ref: `${meeting}/${first.id}` };
  }
  return { state: now - Date.parse(end) < POSTS_WITHIN_MS ? 'waiting' : 'none' };
}

/** The meetings on the person's calendar in the window that they sat in, each with where its transcript is. */
export async function meetings(call: ProductCall, w: DayWindow, now: number): Promise<Activity[]> {
  const got = (await all<Event>(call, '/v1.0/me/calendarView', { startDateTime: iso(w.start), endDateTime: iso(w.end), $select: 'id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus,attendees,organizer,isOnlineMeeting,onlineMeeting,webLink', $orderby: 'start/dateTime', $top: '100' })).filter(attended);
  return Promise.all(
    got.map(async (e): Promise<Activity> => {
      const at = utc(e.start!.dateTime);
      const end = utc(e.end!.dateTime);
      const people = [nameOf(e.organizer), ...(e.attendees ?? []).map(nameOf)].filter((n, i, a) => a.indexOf(n) === i);
      const join = e.isOnlineMeeting ? e.onlineMeeting?.joinUrl : undefined;
      // A meeting that has not started has no transcript to look for yet.
      const t = join && Date.parse(at) <= now ? await transcriptOf(call, join, at, end, now).catch(() => undefined) : undefined;
      return { id: `meeting:${e.id}`, kind: 'meeting', at, end, title: e.subject || '(no title)', who: people.slice(0, 4), people: people.length, ...((join ?? e.webLink) ? { href: join ?? e.webLink } : {}), ...(t ? { transcript: t.state, ...(t.ref ? { transcriptRef: t.ref } : {}) } : {}) };
    }),
  );
}

/** The Teams calls the person's chats hold in the window: each one a call-ended event, with its length and who was on it. Calls held in a meeting's chat are its meeting. */
export async function calls(call: ProductCall, w: DayWindow, person: string | undefined): Promise<Activity[]> {
  const chats = (await call('/v1.0/me/chats', { $expand: 'members,lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: '50' })).body as List<Chat>;
  const recent = (chats.value ?? []).filter((c) => (c.chatType === 'oneOnOne' || c.chatType === 'group') && Date.parse(c.lastMessagePreview?.createdDateTime ?? '') >= w.start.getTime()).slice(0, CHATS);
  const found = await Promise.all(
    recent.map(async (c): Promise<Activity[]> => {
      const me = c.members?.find((m) => person && m.email?.toLowerCase() === person.toLowerCase())?.userId;
      const msgs = await all<ChatMessage>(call, `/v1.0/me/chats/${encodeURIComponent(c.id)}/messages`, { $filter: `lastModifiedDateTime gt ${iso(w.start)} and lastModifiedDateTime lt ${iso(w.end)}`, $orderby: 'lastModifiedDateTime desc', $top: '50' });
      return msgs
        .filter((m) => m.messageType === 'systemEventMessage' && m.eventDetail?.['@odata.type'] === '#microsoft.graph.callEndedEventMessageDetail' && m.eventDetail.callEventType !== 'meeting' && m.createdDateTime)
        .map((m): Activity => {
          const d = m.eventDetail!;
          const end = utc(m.createdDateTime!);
          const others = (d.callParticipants ?? []).map((x) => x.participant?.user).filter((u) => u && u.id !== me).map((u) => u!.displayName || 'someone');
          const title = c.topic || others.join(', ') || (c.members ?? []).filter((x) => x.userId !== me).map((x) => x.displayName ?? 'someone').join(', ') || 'a call';
          return { id: `call:${m.id}`, kind: 'call', at: new Date(Date.parse(end) - durationMs(d.callDuration)).toISOString(), end, title, who: others.slice(0, 4), people: others.length + 1, dir: me && d.initiator?.user?.id === me ? 'out' : 'in', ...(c.webUrl ? { href: c.webUrl } : {}) };
        });
    }),
  );
  return found.flat();
}

export const microsoftSource: DaySource = {
  name: 'microsoft',
  live: true,
  kinds: ['mail-in', 'mail-out', 'meeting', 'call'],
  async read(ctx, p, w, tools) {
    const call = tools.reads(GRAPH);
    // Tools that are on but none at Graph are a gap too, never an empty day.
    if (!call) return { activity: [], gap: tools.gap ?? 'unreached' };
    const now = Date.now();
    // Each part stands alone: one the person's tools cannot reach leaves the rest of the day.
    const parts = await Promise.allSettled([mailIn(call, w), mailOut(call, w), meetings(call, w, now), calls(call, w, tools.person)]);
    const names = ['mail in', 'mail sent', 'meetings', 'calls'];
    parts.forEach((r, i) => r.status === 'rejected' && ctx.log.warn('day.part.failed', { source: 'microsoft', part: names[i], userId: p.userId, error: (r.reason as Error).message }));
    const activity = parts.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const failed = parts.every((r) => r.status === 'rejected');
    if (failed) throw (parts[0] as PromiseRejectedResult).reason;
    return { activity };
  },
};
