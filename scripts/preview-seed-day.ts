/**
 * The preview hub's day (VAN-3157, VAN-5052): a stand-in for the runtime's
 * live sessions and its gate, answering Ada's Microsoft 365 as Graph would,
 * so Today's "Your day" has a believable morning to tell. The day is laid
 * out back from the moment the preview starts: a meeting with its
 * transcript, four conversations back to back, a call, a burst of mail
 * between, a meeting that just ended whose transcript is not posted yet,
 * and one still to come. Started with PREVIEW_DAY=extreme, the day holds
 * the brief's extremes too: 300 mails, 40 of them in one hour, a six-hour
 * meeting of 65 people over two others, and short meetings back to back.
 * The organization switches the mail template on; the items Ada closed
 * come from the hub itself. Started with PREVIEW_DAY=none, it stays off,
 * as on a hub with no Microsoft 365 tools.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Where the preview's runtime keeps its gate. */
export const GATE = 'https://gate.example.com';
const LIVE = 'https://runtime.example.com/v1/live';
const GRAPH = 'graph.microsoft.com';

/** The personal live template the catalog offers: Microsoft 365 as the person. */
export const MAIL_TEMPLATE = { blueprint: 'agent_template', key: 'mail', title: 'Mail', fields: { version: 3, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' } };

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
const who = (name: string) => ({ emailAddress: { name, address: `${name.split(' ')[0]!.toLowerCase()}@example.com` } });

interface Meeting {
  readonly id: string;
  readonly subject: string;
  readonly from: number;
  readonly to: number;
  readonly people: readonly string[];
  /** Whether Teams posted a transcript for it. */
  readonly transcript: boolean;
}

const EXTREME = process.env['PREVIEW_DAY'] === 'extreme';
const CROWD = Array.from({ length: 65 }, (_, i) => `${['Sam', 'Bob', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal'][i % 8]} ${['Sample', 'Example', 'Placeholder', 'Tester', 'Demo'][Math.floor(i / 8) % 5]} ${Math.floor(i / 40) + 1}`);
const EXTREMES: readonly Meeting[] = [
  { id: 'm-party', subject: 'Year-end celebration for the whole floor, with the leadership team and guests', from: -420, to: -60, people: CROWD, transcript: false },
  { id: 'm-sync-1', subject: 'Comet sync', from: -560, to: -545, people: ['Cy', 'Dee'], transcript: true },
  { id: 'm-sync-2', subject: 'Beacon sync', from: -545, to: -530, people: ['Bob', 'Eve'], transcript: false },
  { id: 'm-sync-3', subject: 'Globex sync', from: -530, to: -515, people: ['Hal', 'Fay'], transcript: true },
];

const MEETINGS: readonly Meeting[] = [
  ...(EXTREME ? EXTREMES : []),
  { id: 'm-beacon', subject: 'Beacon roadmap walk', from: -335, to: -305, people: ['Sam Sample', 'Bob', 'Cy'], transcript: true },
  { id: 'm-comet', subject: 'Comet standup', from: -250, to: -235, people: ['Cy', 'Dee', 'Eve', 'Fay', 'Gus'], transcript: true },
  { id: 'm-globex', subject: 'Globex renewal terms with the account team', from: -233, to: -190, people: ['Hal', 'Bob', 'Sam Sample', 'Eve', 'Dee', 'Fay'], transcript: true },
  { id: 'm-delta', subject: 'Delta Portal design review', from: -188, to: -140, people: ['Cy', 'Gus'], transcript: false },
  { id: 'm-ember', subject: 'Ember launch check-in', from: -48, to: -18, people: ['Sam Sample', 'Eve', 'Fay', 'Hal'], transcript: false },
  { id: 'm-acme', subject: 'Acme quarterly review', from: 40, to: 100, people: ['Bob', 'Hal'], transcript: false },
];
const join = (m: Meeting): string => `https://teams.example.com/l/meetup-join/${m.id}`;

const SENDERS = ['Fay', 'Fay', 'Gus', 'Fay', 'Hal', 'Gus', 'Fay', 'Eve', 'Fay', 'Gus', 'Fay', 'Bob', 'Fay', 'Gus', 'Dee', 'Fay', 'Hal', 'Fay', 'Gus', 'Fay', 'Cy', 'Fay'];
const SUBJECTS = ['Globex order 4471 shipped', 'Globex order 4472 held for review', 'Refund for Acme', 'Price change on the Ember line', 'Beacon stock count', 'Comet returns this week', 'Globex order 4473 shipped'];
const MAIL_IN = [
  { min: -380, from: 'Sam Sample', subject: 'Agenda for the Beacon walk' },
  { min: -362, from: 'Bob', subject: 'Notes from Friday' },
  ...[-245, -228, -200, -170, -150].map((min, i) => ({ min, from: ['Eve', 'Dee', 'Hal', 'Gus', 'Cy'][i]!, subject: ['Standup notes', 'Globex contract, redlined', 'Can you look at this today?', 'Delta Portal sketches', 'Lunch?'][i]! })),
  ...SENDERS.map((from, i) => ({ min: -128 + i * 2.6, from, subject: SUBJECTS[i % SUBJECTS.length]! })),
  { min: -8, from: 'Eve', subject: 'Ember launch: the checklist' },
  ...(EXTREME ? Array.from({ length: 300 - 30 }, (_, i) => ({ min: i < 40 ? -95 + i * 1.4 : -720 + (i - 40) * 3, from: SENDERS[i % SENDERS.length]!, subject: `${SUBJECTS[i % SUBJECTS.length]!} (${i + 1})` })) : []),
];
const MAIL_OUT = [
  { min: -298, to: ['Sam Sample', 'Bob'], subject: 'Re: Agenda for the Beacon walk' },
  { min: -112, to: ['Fay'], subject: 'Re: Globex order 4472 held for review' },
  { min: -104, to: ['Gus', 'Hal'], subject: 'Re: Refund for Acme' },
  { min: -12, to: ['Eve'], subject: 'Re: Ember launch: the checklist' },
];

const VTT = (m: Meeting): string =>
  `WEBVTT\n\n${m.people
    .slice(0, 3)
    .flatMap((p, i) => [`${i * 2 + 1}\n00:0${i}:0${i + 1}.000 --> 00:0${i}:30.000\n<v ${p}>${['Let us start where we left off.', 'The numbers are in the sheet; the short version is that we are on track.', 'Then we agree. I will send the summary after this.'][i]}</v>`])
    .join('\n\n')}\n`;

/** What Graph answers for each path, as the person. */
function graph(path: string, query: Readonly<Record<string, string>>): [number, unknown] {
  if (path === '/v1.0/me/mailFolders/inbox/messages') return [200, { value: MAIL_IN.filter((m) => m.min <= 0).map((m, i) => ({ id: `in-${i}`, subject: m.subject, from: who(m.from), receivedDateTime: at(m.min), webLink: `https://outlook.example.com/mail/in-${i}` })) }];
  if (path === '/v1.0/me/mailFolders/sentitems/messages') return [200, { value: MAIL_OUT.map((m, i) => ({ id: `out-${i}`, subject: m.subject, toRecipients: m.to.map(who), sentDateTime: at(m.min), webLink: `https://outlook.example.com/mail/out-${i}` })) }];
  if (path === '/v1.0/me/calendarView')
    return [200, { value: MEETINGS.map((m) => ({ id: m.id, subject: m.subject, start: cal(m.from), end: cal(m.to), showAs: 'busy', responseStatus: { response: 'accepted' }, organizer: who(m.people[0]!), attendees: m.people.slice(1).map(who), isOnlineMeeting: true, onlineMeeting: { joinUrl: join(m) } })) }];
  if (path === '/v1.0/me/onlineMeetings') {
    const m = MEETINGS.find((x) => (query['$filter'] ?? '').includes(join(x)));
    return [200, { value: m ? [{ id: `om-${m.id}` }] : [] }];
  }
  const tx = /^\/v1\.0\/me\/onlineMeetings\/om-([^/]+)\/transcripts(?:\/(t1)\/content)?$/.exec(path);
  if (tx) {
    const m = MEETINGS.find((x) => x.id === tx[1]);
    if (!m) return [404, { error: { code: 'NotFound' } }];
    if (tx[2]) return [200, VTT(m)];
    return [200, { value: m.transcript && m.to <= 0 ? [{ id: 't1', createdDateTime: at(m.to + 4) }] : [] }];
  }
  if (path === '/v1.0/me/chats')
    return [200, { value: [{ id: 'chat-dee', chatType: 'oneOnOne', webUrl: 'https://teams.example.com/l/chat/chat-dee', lastMessagePreview: { createdDateTime: at(-92) }, members: [{ displayName: 'Ada Example', email: 'ada@example.com', userId: 'u-ada' }, { displayName: 'Dee', email: 'dee@example.com', userId: 'u-dee' }] }] }];
  if (path === '/v1.0/me/chats/chat-dee/messages')
    return [200, { value: [{ id: 'call-1', messageType: 'systemEventMessage', createdDateTime: at(-92), eventDetail: { '@odata.type': '#microsoft.graph.callEndedEventMessageDetail', callEventType: 'call', callDuration: 'PT11M', initiator: { user: { id: 'u-dee' } }, callParticipants: [{ participant: { user: { id: 'u-ada', displayName: 'Ada Example' } } }, { participant: { user: { id: 'u-dee', displayName: 'Dee' } } }] } }] }];
  return [404, { error: { code: 'NotFound' } }];
}

/** A stand-in for the runtime's live sessions and its gate; anything else goes to the next stand-in. */
export function dayEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';
      if (url === LIVE && method === 'POST') {
        const { session } = JSON.parse(String(init?.body ?? '{}')) as { session: string };
        return Response.json({ session, secret: `preview-${session}`, until: new Date(T0 + 86_400_000).toISOString(), grant: true, tools: TOOLS, skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
      }
      if (url.startsWith(`${LIVE}/`) && method === 'DELETE') return Response.json({ ended: true });
      const tool = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(url);
      if (tool) {
        if (TOOLS.find((x) => x.id === decodeURIComponent(tool[1]!))?.changes) return Response.json({ state: 'refused', text: 'the preview changes nothing' });
        const { path, query } = (JSON.parse(String(init?.body ?? '{}')) as { inputs: { path: string; query?: Record<string, string> } }).inputs;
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
  await call(ada.headers, 'PUT', '/switches/mail', { on: true, version: MAIL_TEMPLATE.fields.version });
}
