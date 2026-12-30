/**
 * The preview hub's day (VAN-3157, VAN-5052): a stand-in for the runtime's
 * live sessions and its gate, answering Ada's Microsoft 365 as Graph would,
 * so Today's "Your day" has a believable morning to tell. The day is laid
 * out back from the moment the preview starts: a meeting with its
 * transcript, four conversations back to back, a call, a burst of mail
 * between, Teams chats and channel posts (`preview-seed-teams.ts`), a
 * meeting that just ended whose transcript is not posted yet,
 * and one still to come on Zoom. Around them, the calendar's entries: a
 * block of focus, the day's place of work, a tentative lunch talk, and time
 * out of office. Mail carries its marks: some from customers outside the
 * organization, some from the manager, one marked important, a few sorted
 * into Other, filed, archived, or deleted since, and the ones Ada replied
 * to or forwarded. Started with PREVIEW_DAY=extreme, the day holds
 * the brief's extremes too: 300 mails, 40 of them in one hour, a six-hour
 * meeting of 65 people over two others, and short meetings back to back.
 * The organization switches the mail template on; the items Ada closed
 * come from the hub itself. Started with PREVIEW_DAY=none, it stays off,
 * as on a hub with no Microsoft 365 tools. Started with PREVIEW_DAY=free, the
 * calendar holds time out of office and no meeting. Started with PREVIEW_DAY=sign-in,
 * the tools are on but Ada never signed in for them, as on a first visit.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { idOf, teamsGraph } from './preview-seed-teams.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Where the preview's runtime keeps its gate. */
export const GATE = 'https://gate.example.com';
const LIVE = 'https://runtime.example.com/v1/live';
const GRAPH = 'graph.microsoft.com';

/** The personal live template the runtime runs: Microsoft 365 as the person. */
export const MAIL_TEMPLATE = { name: 'mail', title: 'Mail', version: 3, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed', tools: 'mail at draft: person', holds: [{ tool: 'mail', level: 'draft' }] };

const TOOLS = [
  { id: 'mail.read', tier: 'person', product: GRAPH, title: 'Read mail' },
  { id: 'mail.calendar', tier: 'person', product: GRAPH, title: 'Read the calendar' },
  { id: 'mail.meetings', tier: 'person', product: GRAPH, title: 'Read meetings and transcripts' },
  { id: 'mail.chats', tier: 'person', product: GRAPH, title: 'Read Teams chats' },
  { id: 'mail.draft', tier: 'person', product: GRAPH, title: 'Draft a mail', changes: true },
];

const T0 = Date.now();
/** An instant some minutes from the preview's start, as Graph writes a calendar time (UTC, no zone) or a message time. */
const at = (min: number): string => new Date(T0 + min * 60_000).toISOString();
const cal = (min: number): { dateTime: string; timeZone: string } => ({ dateTime: at(min).slice(0, 19), timeZone: 'UTC' });
/** Where each sender writes from: most are colleagues, a few are customers outside the organization. */
const OUTSIDE: Readonly<Record<string, string>> = { Hal: 'globex.example', Bob: 'acme.example' };
const addressOf = (name: string): string => `${name.split(' ')[0]!.toLowerCase()}@${OUTSIDE[name.split(' ')[0]!] ?? 'example.com'}`;
const who = (name: string) => ({ emailAddress: { name, address: addressOf(name) } });
/** Inside mailboxes that are no person: a shared alerts mailbox in the directory, and a group it does not list as a user. */
const ALERTS = ['Platform Alerts', 'Build Notices'] as const;
/** The colleagues with a photo in the directory; the rest draw their initials. */
const PHOTOS: Readonly<Record<string, readonly [string, string]>> = { 'Sam Sample': ['#c7d2fe', '#4f46e5'], Eve: ['#fde68a', '#b45309'], Cy: ['#bbf7d0', '#047857'], Fay: ['#fecdd3', '#be123c'] };
const photoOf = ([bg, fg]: readonly [string, string]): string =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="${bg}"/><circle cx="24" cy="19" r="9" fill="${fg}"/><path d="M6 48c2-11 9-16 18-16s16 5 18 16z" fill="${fg}"/></svg>`).toString('base64');

interface Meeting {
  readonly id: string;
  readonly subject: string;
  readonly from: number;
  readonly to: number;
  readonly people: readonly string[];
  /** Whether Teams posted a transcript for it. */
  readonly transcript: boolean;
  /** Where it is joined; Teams when not named. */
  readonly app?: 'zoom' | 'none';
  readonly showAs?: string;
  readonly allDay?: boolean;
  readonly response?: string;
  /** The series it is a sitting of; one earlier sitting stands behind it. */
  readonly series?: string;
}

const EXTREME = process.env['PREVIEW_DAY'] === 'extreme';
const CROWD = Array.from({ length: 65 }, (_, i) => `${['Sam', 'Bob', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal'][i % 8]} ${['Sample', 'Example', 'Placeholder', 'Tester', 'Demo'][Math.floor(i / 8) % 5]} ${Math.floor(i / 40) + 1}`);
const EXTREMES: readonly Meeting[] = [
  { id: 'm-party', subject: 'Year-end celebration for the whole floor, with the leadership team and guests', from: -420, to: -60, people: CROWD, transcript: false },
  { id: 'm-sync-1', subject: 'Comet sync', from: -560, to: -545, people: ['Cy', 'Dee'], transcript: true },
  { id: 'm-sync-2', subject: 'Beacon sync', from: -545, to: -530, people: ['Bob', 'Eve'], transcript: false },
  { id: 'm-sync-3', subject: 'Globex sync', from: -530, to: -515, people: ['Hal', 'Fay'], transcript: true },
];

const ALL: readonly Meeting[] = [
  ...(EXTREME ? EXTREMES : []),
  { id: 'm-beacon', subject: 'Beacon roadmap walk', from: -335, to: -305, people: ['Sam Sample', 'Bob', 'Cy'], transcript: true },
  { id: 'm-comet', subject: 'Comet standup', from: -250, to: -235, people: ['Cy', 'Dee', 'Eve', 'Fay', 'Gus'], transcript: true },
  { id: 'm-globex', subject: 'Globex renewal terms with the account team', from: -233, to: -190, people: ['Hal', 'Bob', 'Sam Sample', 'Eve', 'Dee', 'Fay'], transcript: true, series: 's-globex' },
  { id: 'm-delta', subject: 'Delta Portal design review', from: -188, to: -140, people: ['Cy', 'Gus'], transcript: false },
  // One Ada owes an answer to, over the end of the review.
  { id: 'm-vendor', subject: 'Umbrella intro', from: -160, to: -112, people: ['Dee', 'Hal'], transcript: false, response: 'notResponded' },
  { id: 'm-ember', subject: 'Ember launch check-in', from: -48, to: -18, people: ['Sam Sample', 'Eve', 'Fay', 'Hal'], transcript: false },
  { id: 'm-acme', subject: 'Acme quarterly review', from: 40, to: 100, people: ['Bob', 'Hal'], transcript: false, app: 'zoom' },
  { id: 'm-focus', subject: 'Focus: Globex pricing model', from: -110, to: -60, people: ['Ada Example'], transcript: false, app: 'none' },
  { id: 'm-dentist', subject: 'Dentist', from: 120, to: 210, people: ['Ada Example'], transcript: false, app: 'none', showAs: 'oof' },
  { id: 'm-office', subject: 'Working from the Beacon office', from: 0, to: 0, people: ['Ada Example'], transcript: false, app: 'none', showAs: 'free', allDay: true },
  { id: 'm-lunch', subject: 'Lunch and learn: agents at work', from: 140, to: 200, people: ['Cy', 'Ada Example', 'Gus'], transcript: false, response: 'tentativelyAccepted', showAs: 'tentative' },
];
const MEETINGS = process.env['PREVIEW_DAY'] === 'free' ? ALL.filter((m) => m.id === 'm-dentist' || m.id === 'm-office') : ALL;
/** The sittings before today, read only when a card asks for the last time. */
const EARLIER: readonly Meeting[] = [{ id: 'm-globex-before', subject: 'Globex renewal terms with the account team', from: -233 - 14 * 1440, to: -190 - 14 * 1440, people: ['Hal', 'Bob', 'Sam Sample'], transcript: true, series: 's-globex' }];
const join = (m: Meeting): string => `https://teams.example.com/l/meetup-join/${m.id}`;

const SENDERS = ['Fay', 'Fay', 'Gus', 'Fay', 'Hal', 'Gus', 'Fay', 'Eve', 'Fay', 'Gus', 'Fay', 'Bob', 'Fay', 'Gus', 'Dee', 'Fay', 'Hal', 'Fay', 'Gus', 'Fay', 'Cy', 'Fay'];
const SUBJECTS = ['Globex order 4471 shipped', 'Globex order 4472 held for review', 'Refund for Acme', 'Price change on the Ember line', 'Beacon stock count', 'Comet returns this week', 'Globex order 4473 shipped'];
/** A mail that came: where it sits now, and its marks, as Graph keeps them. */
interface Came {
  readonly min: number;
  readonly from: string;
  readonly subject: string;
  readonly folder?: 'f-inbox' | 'f-deleted' | 'f-archive' | 'f-orders';
  readonly high?: boolean;
  readonly other?: boolean;
  /** Written to Ada herself, so it waits for her reply. */
  readonly mine?: true;
}
const MAIL_IN: readonly Came[] = [
  { min: -380, from: 'Sam Sample', subject: 'Agenda for the Beacon walk', high: true },
  { min: -362, from: 'Bob', subject: 'Notes from Friday', folder: 'f-archive' },
  { min: -300, from: 'Dee', subject: 'Weekly digest: what shipped', other: true, folder: 'f-deleted' },
  ...[-245, -228, -200, -170, -150].map((min, i) => ({ min, from: ['Eve', 'Hal', 'Sam Sample', 'Gus', 'Cy'][i]!, subject: ['Standup notes', 'Globex contract, redlined', 'Can you look at this today?', 'Delta Portal sketches', 'Lunch?'][i]!, high: i === 1, ...(i === 2 ? { mine: true as const } : {}) })),
  ...SENDERS.map((from, i) => ({ min: -128 + i * 2.6, from, subject: SUBJECTS[i % SUBJECTS.length]!, ...(i % 5 === 3 ? { folder: 'f-orders' as const } : {}), ...(i % 7 === 6 ? { other: true } : {}) })),
  { min: -8, from: 'Eve', subject: 'Ember launch: the checklist' },
  { min: -342, from: ALERTS[0], subject: 'Disk at 85% on the Beacon build host' },
  { min: -140, from: ALERTS[1], subject: 'Nightly build passed' },
  { min: -66, from: ALERTS[0], subject: 'Comet API error rate back under 1%' },
  ...(EXTREME ? Array.from({ length: 300 - 31 }, (_, i) => ({ min: i < 40 ? -95 + i * 1.4 : -720 + (i - 40) * 3, from: SENDERS[i % SENDERS.length]!, subject: `${SUBJECTS[i % SUBJECTS.length]!} (${i + 1})` })) : []),
];
const MAIL_OUT = [
  { min: -298, to: ['Sam Sample', 'Bob'], subject: 'Re: Agenda for the Beacon walk' },
  { min: -112, to: ['Fay'], subject: 'Re: Globex order 4472 held for review' },
  { min: -104, to: ['Gus', 'Hal'], subject: 'Fwd: Refund for Acme' },
  { min: -12, to: ['Eve'], subject: 'Re: Ember launch: the checklist' },
];
/** A conversation is its subject without the reply or forward word, as Outlook threads them. */
const thread = (subject: string): string => `c-${subject.replace(/^(re|fwd?): /i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
/** Outlook's last verb on a mail that came: 102 replied, 104 forwarded. */
const verbOf = (m: Came): number | undefined => {
  const out = MAIL_OUT.find((o) => o.min > m.min && thread(o.subject) === thread(m.subject));
  return out ? (out.subject.startsWith('Fwd') ? 104 : 102) : undefined;
};
const FOLDERS: Readonly<Record<string, string>> = { inbox: 'f-inbox', deleteditems: 'f-deleted', archive: 'f-archive', sentitems: 'f-sent', drafts: 'f-drafts', outbox: 'f-outbox', junkemail: 'f-junk' };
const MAIL_SELF = 'https://outlook.example.com/mail';

const VTT = (m: Meeting): string =>
  `WEBVTT\n\n${m.people
    .slice(0, 3)
    .flatMap((p, i) => [`${i * 2 + 1}\n00:0${i}:0${i + 1}.000 --> 00:0${i}:30.000\n<v ${p}>${['Let us start where we left off.', 'The numbers are in the sheet; the short version is that we are on track.', 'Then we agree. I will send the summary after this.'][i]}</v>`])
    .join('\n\n')}\n`;

/** A meeting as Graph's calendar holds it: Teams made in Outlook, Zoom pasted in its place, or nothing to join. */
function eventOf(m: Meeting) {
  const day = new Date(T0);
  day.setHours(0, 0, 0, 0);
  const allDay = m.allDay ? { start: { dateTime: day.toISOString().slice(0, 19), timeZone: 'UTC' }, end: { dateTime: new Date(day.getTime() + 86_400_000).toISOString().slice(0, 19), timeZone: 'UTC' } } : { start: cal(m.from), end: cal(m.to) };
  const app = m.app === 'zoom' ? { isOnlineMeeting: false, location: { displayName: 'https://example.zoom.us/j/5550100' } } : m.app === 'none' ? { isOnlineMeeting: false, location: { displayName: m.showAs === 'oof' ? 'Downtown' : '' } } : { isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness', onlineMeeting: { joinUrl: join(m) } };
  return { id: m.id, subject: m.subject, ...allDay, isAllDay: !!m.allDay, showAs: m.showAs ?? 'busy', responseStatus: { response: m.response ?? 'accepted' }, organizer: who(m.people[0]!), attendees: m.people.slice(1).map(who), webLink: `https://outlook.example.com/calendar/${m.id}`, ...(m.series ? { seriesMasterId: m.series } : {}), ...app };
}

/** What Graph answers for each path, as the person. */
function graph(path: string, query: Readonly<Record<string, string>>): [number, unknown] {
  const folder = /^\/v1\.0\/me\/mailFolders\/([^/]+)$/.exec(path);
  if (folder) {
    const name = decodeURIComponent(folder[1]!);
    if (name === 'f-orders') return [200, { id: name, displayName: 'Orders' }];
    return FOLDERS[name] ? [200, { id: FOLDERS[name] }] : [404, { error: { code: 'ErrorFolderNotFound' } }];
  }
  if (path === '/v1.0/organization') return [200, { value: [{ verifiedDomains: [{ name: 'example.com' }] }] }];
  if (path === '/v1.0/me') return [200, { id: idOf('Ada Example'), mail: addressOf('Ada Example') }];
  if (path === '/v1.0/me/manager') return [200, { mail: 'sam@example.com', userPrincipalName: 'sam@example.com' }];
  if (path === '/v1.0/users') {
    const asked = [...(query['$filter'] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    const names = [...new Set([...MAIL_IN.map((m) => m.from), ...MEETINGS.flatMap((m) => m.people)])].filter((n) => n !== ALERTS[1]);
    return [200, { value: names.filter((n) => asked.includes(addressOf(n))).map((n) => (n === ALERTS[0] ? { id: idOf(n), givenName: null, surname: null, mail: addressOf(n) } : { id: idOf(n), givenName: n.split(' ')[0], surname: n.split(' ')[1] ?? null, mail: addressOf(n) })) }];
  }
  // The newest mail some people wrote Ada, as a call's card asks.
  if (path === '/v1.0/me/messages' && (query['$filter'] ?? '').includes('from/emailAddress')) {
    const m = MAIL_IN.filter((x) => x.min <= 0 && query['$filter']!.includes(`'${addressOf(x.from)}'`)).sort((a, b) => b.min - a.min)[0];
    return [200, { value: m ? [{ subject: m.subject, receivedDateTime: at(m.min), conversationId: thread(m.subject), webLink: `${MAIL_SELF}/in-0` }] : [] }];
  }
  if (path === '/v1.0/me/mailFolders/sentitems/messages' && (query['$filter'] ?? '').startsWith('conversationId')) return [200, { value: MAIL_OUT.filter((m) => query['$filter']!.includes(`'${thread(m.subject)}'`)).map((_, i) => ({ id: `out-${i}` })) }];
  if (path === '/v1.0/me/messages' || path === '/v1.0/me/mailFolders/inbox/messages')
    return [
      200,
      {
        value: MAIL_IN.filter((m) => m.min <= 0 && (path === '/v1.0/me/messages' || !m.folder || m.folder === 'f-inbox')).map((m, i) => {
          const verb = verbOf(m);
          return { id: `in-${i}`, subject: m.subject, from: who(m.from), receivedDateTime: at(m.min), webLink: `${MAIL_SELF}/in-${i}`, parentFolderId: m.folder ?? 'f-inbox', importance: m.high ? 'high' : 'normal', inferenceClassification: m.other ? 'other' : 'focused', conversationId: thread(m.subject), ...(m.mine ? { toRecipients: [who('Ada Example')] } : {}), ...(verb ? { singleValueExtendedProperties: [{ id: 'Integer 0x1081', value: String(verb) }] } : {}) };
        }),
      },
    ];
  if (path === '/v1.0/me/mailFolders/sentitems/messages') return [200, { value: MAIL_OUT.map((m, i) => ({ id: `out-${i}`, subject: m.subject, toRecipients: m.to.map(who), sentDateTime: at(m.min), webLink: `${MAIL_SELF}/out-${i}`, conversationId: thread(m.subject) })) }];
  if (path === '/v1.0/me/calendarView') {
    // A window that starts on an earlier day also holds the sittings before today.
    const from = Date.parse(query['startDateTime'] ?? at(0));
    return [200, { value: [...EARLIER.filter((m) => T0 + m.from * 60_000 >= from), ...MEETINGS].filter((m) => !(query['$filter'] ?? '').startsWith('seriesMasterId') || m.series).map(eventOf) }];
  }
  if (path === '/v1.0/me/onlineMeetings') {
    const m = [...EARLIER, ...MEETINGS].find((x) => (query['$filter'] ?? '').includes(join(x)));
    return [200, { value: m ? [{ id: `om-${m.id}` }] : [] }];
  }
  const tx = /^\/v1\.0\/me\/onlineMeetings\/om-([^/]+)\/transcripts(?:\/(t1)\/content)?$/.exec(path);
  if (tx) {
    const m = [...EARLIER, ...MEETINGS].find((x) => x.id === tx[1]);
    if (!m) return [404, { error: { code: 'NotFound' } }];
    if (tx[2]) return [200, VTT(m)];
    return [200, { value: m.transcript && m.to <= 0 ? [{ id: 't1', createdDateTime: at(m.to + 4) }] : [] }];
  }
  return teamsGraph(path) ?? [404, { error: { code: 'NotFound' } }];
}

/** A stand-in for the runtime's live sessions and its gate; anything else goes to the next stand-in. */
export function dayEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (url === LIVE && method === 'POST') {
        const { session } = JSON.parse(String(init?.body ?? '{}')) as { session: string };
        return Response.json({ session, secret: `preview-${session}`, until: new Date(T0 + 86_400_000).toISOString(), grant: process.env['PREVIEW_DAY'] !== 'sign-in', tools: TOOLS, skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
      }
      if (url.startsWith(`${LIVE}/`) && method === 'DELETE') return Response.json({ ended: true });
      const tool = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(url);
      if (tool) {
        if (TOOLS.find((x) => x.id === decodeURIComponent(tool[1]!))?.changes) return Response.json({ state: 'refused', text: 'the preview changes nothing' });
        const { path, query, save } = (JSON.parse(String(init?.body ?? '{}')) as { inputs: { path: string; query?: Record<string, string>; save?: boolean } }).inputs;
        const face = /^\/v1\.0\/users\/([^/]+)\/photos\/48x48\/\$value$/.exec(path);
        if (face && save) {
          const name = Object.keys(PHOTOS).find((n) => idOf(n) === face[1]);
          return Response.json(name ? { state: 'succeeded', text: '200 OK\nphoto', file: { type: 'image/svg+xml', data: photoOf(PHOTOS[name]!) } } : { state: 'failed', text: '404 Not Found\n{}' });
        }
        const [status, body] = graph(path, query ?? {});
        return Response.json({ state: 'succeeded', text: `${status} ${status < 300 ? 'OK' : 'Not Found'}\n${typeof body === 'string' ? body : JSON.stringify(body)}` });
      }
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}

/** The organization turns Microsoft 365 on for every person; Ada's day reads through it. */
export async function seedDay(_t: TestApp, call: Call, ada: { readonly headers: Record<string, string> }): Promise<void> {
  if (process.env['PREVIEW_DAY'] === 'none') return;
  await call(ada.headers, 'PUT', '/switches/mail', { on: true, version: MAIL_TEMPLATE.version });
}
