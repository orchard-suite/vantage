/**
 * Microsoft 365 as a source of a person's day (VAN-3157 points 4 to 9),
 * read on Graph as the person through their own reads at the gate: the
 * mail that came and went (`microsoft-mail.ts`), the calendar, and where
 * each meeting's transcript is. Teams, its chats, calls, and channels, are
 * sources of their own (`microsoft-teams.ts`), read by their own tool.
 *
 * The calendar holds two kinds: a meeting, which has a join link or other
 * people in it, and an entry, which has neither (time off, a block of
 * focus). Each says how it shows the person's time; a meeting says the app
 * it is joined on and its join link, whether the person declined it or owes
 * its organizer an answer, and who in it is from outside.
 * Which of them Today shows is the person's to pick (`../lanes.ts`).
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
/** How many people from outside a meeting names. */
const GUESTS = 3;
const KEPT = 512;

export interface Event {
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
  readonly seriesMasterId?: string | null;
}
type List<T> = { readonly value?: readonly T[]; readonly '@odata.nextLink'?: string };

const iso = (d: Date): string => d.toISOString();

/** Whether a calendar entry stands: not cancelled, and with a start and an end. One the person declined stands, marked so. */
export const stands = (e: Event): boolean => !e.isCancelled && !!e.start && !!e.end;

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
 * The person's calendar in the window: each meeting, with where its transcript is and whether they declined it, and
 * each entry with no join link and no one else in it, whatever it shows. An entry for the whole day spans the window.
 * A meeting names the people in it other than the person, its organizer first and no room, and, with the
 * organization's domains, the directory id of each of the first it shows a face for.
 */
export async function calendar(call: ProductCall, w: DayWindow, now: number, self: Self, domains: ReadonlySet<string> = new Set()): Promise<Activity[]> {
  const mine = (a: Address | undefined): boolean => self.addresses.has(addressOf(a));
  const got = (await all<Event>(call, '/v1.0/me/calendarView', { startDateTime: iso(w.start), endDateTime: iso(w.end), $select: 'id,subject,start,end,isAllDay,isCancelled,showAs,responseStatus,attendees,organizer,isOnlineMeeting,onlineMeetingProvider,onlineMeeting,onlineMeetingUrl,location,bodyPreview,webLink,seriesMasterId', $orderby: 'start/dateTime', $top: '100' })).filter(stands);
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
      const response = e.responseStatus?.response;
      const declined = response === 'declined';
      const unanswered = response === 'notResponded' || (response === 'none' && !!e.organizer && !mine(e.organizer));
      // An entry is the person's own time: one they declined holds none of it.
      if (declined && (allDay || show === 'oof' || (!join && !others.length))) return undefined;
      if (allDay || show === 'oof' || (!join && !others.length)) return { ...base, kind: 'entry', who: e.organizer && !mine(e.organizer) ? [nameOf(e.organizer)] : [], ...(allDay ? { allDay } : {}) };
      const people = [...(e.organizer && !mine(e.organizer) ? [e.organizer] : []), ...others].filter((a, i, all) => all.findIndex((b) => (addressOf(b) || nameOf(b)) === (addressOf(a) || nameOf(a))) === i);
      // A Teams meeting that has started may have a transcript; another app's never reaches Graph.
      const t = join?.joins === 'teams' && !declined && Date.parse(at) <= now ? await transcriptOf(call, join.join, at, end, now).catch(() => undefined) : undefined;
      shown.set(base.id, people.slice(0, FACES).map(addressOf));
      const guests = people.filter((a) => outsideOf(addressOf(a), domains)).map(nameOf);
      return { ...base, kind: 'meeting', who: people.slice(0, 4).map(nameOf), people: people.length + 1, ...(join ?? {}), ...(declined ? { declined } : {}), ...(unanswered ? { unanswered } : {}), ...(guests.length ? { guests: { names: guests.slice(0, GUESTS), n: guests.length } } : {}), ...(e.seriesMasterId ? { series: e.seriesMasterId } : {}), ...(t ? { transcript: t.state, ...(t.ref ? { transcriptRef: t.ref } : {}) } : {}) };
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

export const microsoftSource: DaySource = {
  name: 'microsoft',
  live: true,
  kinds: ['mail-in', 'mail-out', 'meeting', 'entry'],
  async read(ctx, p, w, tools) {
    const call = tools.reads(GRAPH);
    // Tools that are on but none at Graph are a gap too, never an empty day; with a switch that holds one behind the catalog, they wait on an admin.
    if (!call) return { activity: [], gap: tools.gap ?? (tools.behind?.(GRAPH) ? 'waiting' : 'unreached') };
    const now = Date.now();
    // What marks a mail is read beside the day; one that cannot be read leaves its mark off, never the mail.
    const [folders, domains, manager, self] = await Promise.all([wellKnown(call, tools.person).catch(() => new Map()), domainsOf(call), managerOf(call), selfOf(call, tools.person)]);
    // Each part stands alone: one the person's tools cannot reach leaves the rest of the day.
    const parts = await Promise.allSettled([mailIn(call, w, { folders, domains, self: self.addresses, ...(manager ? { manager } : {}) }), mailOut(call, w, { domains, ...(manager ? { manager } : {}) }, (counts) => ctx.log.info('day.mail.sent', { userId: p.userId, domains: domains.size, ...counts })), calendar(call, w, now, self, domains)]);
    const names = ['mail in', 'mail sent', 'calendar'];
    parts.forEach((r, i) => r.status === 'rejected' && ctx.log.warn('day.part.failed', { source: 'microsoft', part: names[i], userId: p.userId, error: (r.reason as Error).message }));
    const failed = parts.every((r) => r.status === 'rejected');
    if (failed) throw (parts[0] as PromiseRejectedResult).reason;
    const [came, sent, cal] = parts.map((r) => (r.status === 'fulfilled' ? r.value : []));
    const paired = pairReplies(came!, sent!);
    return { activity: [...paired.came, ...paired.sent, ...cal!] };
  },
};
