/**
 * Microsoft 365 as a source of a person's day (VAN-3157 points 4 to 9),
 * read on Graph as the person through their own reads at the gate: the
 * mail that came and went (`microsoft-mail.ts`), the calendar, where each
 * meeting's transcript is, and the Teams calls their chats hold. A call
 * that leaves no chat event, such as one on a phone number, is not here.
 *
 * The calendar holds two kinds: a meeting, which has a join link or other
 * people in it, and an entry, which has neither (time off, a block of
 * focus). Each says how it shows the person's time; a meeting says the app
 * it is joined on and its join link.
 *
 * The only things kept are which meeting a join link names and which
 * transcript a meeting posted, by id and only in memory, so a meeting
 * whose transcript is ready costs no call the next minute.
 */
import type { Activity, DaySource, DayWindow, JoinsOn, ProductCall, ShowAs, TranscriptState } from '../activity.ts';
import { addressOf, all, domainsOf, mailIn, mailOut, managerOf, nameOf, outsideOf, pairReplies, selfOf, sendersOf, utc, wellKnown, type Address, type Self } from './microsoft-mail.ts';

export const GRAPH = 'graph.microsoft.com';
/** How long after a meeting ends Teams may still post its transcript; past it, a meeting with none was not recorded. */
export const POSTS_WITHIN_MS = 2 * 3_600_000;
/** How early before its start a meeting's transcript may begin, when people join and record early. */
const EARLY_MS = 30 * 60_000;
/** How many of a meeting's people its box can show a face for. */
const FACES = 3;
/** The most chats a read looks into for calls. */
const CHATS = 10;
const KEPT = 512;

interface Event {
  readonly id: string;
  readonly subject?: string;
  readonly start?: { readonly dateTime: string };
  readonly end?: { readonly dateTime: string };
  readonly isAllDay?: boolean;
  readonly isCancelled?: boolean;
  readonly showAs?: string;
  readonly responseStatus?: { readonly response?: string };
  readonly attendees?: readonly (Address & { readonly type?: string })[];
  readonly organizer?: Address;
  readonly isOnlineMeeting?: boolean;
  readonly onlineMeetingProvider?: string;
  readonly onlineMeeting?: { readonly joinUrl?: string } | null;
  readonly onlineMeetingUrl?: string | null;
  readonly location?: { readonly displayName?: string; readonly locationUri?: string } | null;
  readonly bodyPreview?: string;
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

/** An ISO 8601 duration as Teams writes a call's length (PT1H2M3S), in milliseconds. */
export function durationMs(d: string | undefined): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(d ?? '');
  if (!m) return 0;
  return (((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000;
}

const iso = (d: Date): string => d.toISOString();

/** Whether a calendar entry holds the person's time: held, and not declined. */
export const held = (e: Event): boolean => !e.isCancelled && e.responseStatus?.response !== 'declined' && !!e.start && !!e.end;

const SHOW: Readonly<Record<string, ShowAs>> = { free: 'free', tentative: 'tentative', busy: 'busy', oof: 'oof', workingElsewhere: 'elsewhere' };
/** The apps a join link opens, by the address it points at. */
const APPS: readonly (readonly [JoinsOn, RegExp])[] = [
  ['teams', /https:\/\/teams\.(?:microsoft|live)\.com\/[^\s"'<>]+/i],
  ['zoom', /https:\/\/(?:[\w-]+\.)*zoom\.us\/[^\s"'<>]+/i],
  ['meet', /https:\/\/meet\.google\.com\/[^\s"'<>]+/i],
  ['webex', /https:\/\/(?:[\w-]+\.)*webex\.com\/[^\s"'<>]+/i],
];

/** Where an entry is joined: the online meeting Outlook made for it, or a meeting link in its place or its first words. */
export function joinOf(e: Event): { joins: JoinsOn; join: string } | undefined {
  const made = (e.isOnlineMeeting ? e.onlineMeeting?.joinUrl : undefined) || e.onlineMeetingUrl || undefined;
  if (made) {
    const app = e.onlineMeetingProvider === 'teamsForBusiness' || e.onlineMeetingProvider === 'skypeForBusiness' ? 'teams' : APPS.find(([, re]) => re.test(made))?.[0];
    return { joins: app ?? 'link', join: made };
  }
  const text = [e.location?.locationUri, e.location?.displayName, e.bodyPreview].filter(Boolean).join(' ');
  for (const [joins, re] of APPS) {
    const m = re.exec(text);
    if (m) return { joins, join: m[0] };
  }
  return undefined;
}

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

/**
 * The person's calendar in the window: each meeting they did not decline or leave free, with where its transcript is, and
 * each entry with no join link and no one else in it, whatever it shows. An entry for the whole day spans the window.
 * A meeting names the people in it other than the person, its organizer first and no room, and, with the
 * organization's domains, the directory id of each of the first it shows a face for.
 */
export async function calendar(call: ProductCall, w: DayWindow, now: number, self: Self, domains: ReadonlySet<string> = new Set()): Promise<Activity[]> {
  const mine = (a: Address | undefined): boolean => self.addresses.has(addressOf(a));
  const got = (await all<Event>(call, '/v1.0/me/calendarView', { startDateTime: iso(w.start), endDateTime: iso(w.end), $select: 'id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus,attendees,organizer,isOnlineMeeting,onlineMeetingProvider,onlineMeeting,onlineMeetingUrl,location,bodyPreview,webLink', $orderby: 'start/dateTime', $top: '100' })).filter(held);
  // The addresses of the people each meeting shows a face for, by its id.
  const shown = new Map<string, string[]>();
  const out = await Promise.all(
    got.map(async (e): Promise<Activity | undefined> => {
      const allDay = !!e.isAllDay;
      const at = allDay ? iso(w.start) : utc(e.start!.dateTime);
      const end = allDay ? iso(w.end) : utc(e.end!.dateTime);
      const show = e.showAs ? SHOW[e.showAs] : undefined;
      const join = joinOf(e);
      const others = (e.attendees ?? []).filter((a) => a.type !== 'resource' && !mine(a));
      const base = { id: `meeting:${e.id}`, at, end, title: e.subject || '(no title)', ...(show ? { show } : {}), ...(e.webLink ? { href: e.webLink } : {}) };
      if (allDay || show === 'oof' || (!join && !others.length)) return { ...base, kind: 'entry', who: e.organizer && !mine(e.organizer) ? [nameOf(e.organizer)] : [], ...(allDay ? { allDay } : {}) };
      if (show === 'free') return undefined;
      const people = [...(e.organizer && !mine(e.organizer) ? [e.organizer] : []), ...others].filter((a, i, all) => all.findIndex((b) => (addressOf(b) || nameOf(b)) === (addressOf(a) || nameOf(a))) === i);
      // A Teams meeting that has started may have a transcript; another app's never reaches Graph.
      const t = join?.joins === 'teams' && Date.parse(at) <= now ? await transcriptOf(call, join.join, at, end, now).catch(() => undefined) : undefined;
      shown.set(base.id, people.slice(0, FACES).map(addressOf));
      return { ...base, kind: 'meeting', who: people.slice(0, 4).map(nameOf), people: people.length + 1, ...(join ?? {}), ...(t ? { transcript: t.state, ...(t.ref ? { transcriptRef: t.ref } : {}) } : {}) };
    }),
  );
  const meetings = out.filter((a) => a !== undefined);
  // Only an organization whose domains were read asks the directory, and only about its own people; one it cannot read leaves initials.
  const inside = (a: string): boolean => !!a && domains.size > 0 && !outsideOf(a, domains);
  const asked = [...shown.values()].flat().filter(inside);
  const found = asked.length ? await sendersOf(call, asked) : undefined;
  return meetings.map((a) => {
    const ids = (shown.get(a.id) ?? []).map((addr) => found?.get(addr)).map((s) => (s?.person ? s.id : null));
    return ids.some((id) => id) ? { ...a, faces: ids } : a;
  });
}

/** The Teams calls the person's chats hold in the window: each one a call-ended event, with its length and who was on it. Calls held in a meeting's chat are its meeting. */
export async function calls(call: ProductCall, w: DayWindow, self: Self): Promise<Activity[]> {
  const chats = (await call('/v1.0/me/chats', { $expand: 'members,lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: '50' })).body as List<Chat>;
  const recent = (chats.value ?? []).filter((c) => (c.chatType === 'oneOnOne' || c.chatType === 'group') && Date.parse(c.lastMessagePreview?.createdDateTime ?? '') >= w.start.getTime()).slice(0, CHATS);
  const found = await Promise.all(
    recent.map(async (c): Promise<Activity[]> => {
      const me = self.id ?? c.members?.find((m) => m.email && self.addresses.has(m.email.toLowerCase()))?.userId;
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
  kinds: ['mail-in', 'mail-out', 'meeting', 'call', 'entry'],
  async read(ctx, p, w, tools) {
    const call = tools.reads(GRAPH);
    // Tools that are on but none at Graph are a gap too, never an empty day; with a switch behind the catalog, they wait on an admin.
    if (!call) return { activity: [], gap: tools.gap ?? (tools.behind ? 'waiting' : 'unreached') };
    const now = Date.now();
    // What marks a mail is read beside the day; one that cannot be read leaves its mark off, never the mail.
    const [folders, domains, manager, self] = await Promise.all([wellKnown(call, tools.person).catch(() => new Map()), domainsOf(call), managerOf(call), selfOf(call, tools.person)]);
    // Each part stands alone: one the person's tools cannot reach leaves the rest of the day.
    const parts = await Promise.allSettled([mailIn(call, w, { folders, domains, ...(manager ? { manager } : {}) }), mailOut(call, w, { domains, ...(manager ? { manager } : {}) }, (counts) => ctx.log.info('day.mail.sent', { userId: p.userId, domains: domains.size, ...counts })), calendar(call, w, now, self, domains), calls(call, w, self)]);
    const names = ['mail in', 'mail sent', 'calendar', 'calls'];
    parts.forEach((r, i) => r.status === 'rejected' && ctx.log.warn('day.part.failed', { source: 'microsoft', part: names[i], userId: p.userId, error: (r.reason as Error).message }));
    const failed = parts.every((r) => r.status === 'rejected');
    if (failed) throw (parts[0] as PromiseRejectedResult).reason;
    const [came, sent, cal, rang] = parts.map((r) => (r.status === 'fulfilled' ? r.value : []));
    const paired = pairReplies(came!, sent!);
    return { activity: [...paired.came, ...paired.sent, ...cal!, ...rang!] };
  },
};
