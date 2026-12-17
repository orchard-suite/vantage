import { beforeEach, describe, expect, test } from 'bun:test';
import type { DayWindow, ProductAnswer, ProductCall } from '../activity.ts';
import { calendar, calls, durationMs, forgetMeetings, joinOf, transcriptOf } from './microsoft.ts';
import { domainsOf, forgetFolders, mailIn, mailOut, outsideOf, pairReplies, selfOf } from './microsoft-mail.ts';

const W: DayWindow = { day: '2026-12-11', start: new Date('2026-12-11T06:00:00Z'), end: new Date('2026-12-12T06:00:00Z') };
const NOW = Date.parse('2026-12-11T21:40:00Z');
const JOIN = 'https://teams.example.com/l/meetup-join/ember';
const ME = { addresses: new Set(['user@example.com']) };

/** A product that answers recorded Graph bodies by path, and keeps each call it took. */
function recorded(answers: Record<string, unknown>): { call: ProductCall; asked: { path: string; query?: Readonly<Record<string, string>> }[] } {
  const asked: { path: string; query?: Readonly<Record<string, string>> }[] = [];
  const call: ProductCall = async (path, query) => {
    asked.push({ path, ...(query ? { query } : {}) });
    const body = answers[path];
    const a: ProductAnswer = body === undefined ? { status: 404, body: { error: { code: 'NotFound' } }, said: { state: 'failed', text: '404 Not Found' } } : { status: 200, body, said: { state: 'succeeded', text: '200 OK' } };
    return a;
  };
  return { call, asked };
}

beforeEach(() => {
  forgetMeetings();
  forgetFolders();
});

const NO_MARKS = { folders: new Map(), domains: new Set<string>() };

describe('the Microsoft 365 source', () => {
  test('with no folders known, mail in reads the inbox and sent reads the sent folder, following a next page', async () => {
    const { call, asked } = recorded({
      '/v1.0/me/mailFolders/inbox/messages': { value: [{ id: 'm1', subject: 'Ember launch notes', from: { emailAddress: { name: 'Ada', address: 'ada@example.com' } }, receivedDateTime: '2026-12-11T14:02:00Z', webLink: 'https://outlook.example.com/m1' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/page2?$skip=1' },
      '/v1.0/me/mailFolders/inbox/messages/page2': { value: [{ id: 'm2', from: { emailAddress: { address: 'alerts@example.com' } }, receivedDateTime: '2026-12-11T14:05:00Z' }] },
      '/v1.0/me/mailFolders/sentitems/messages': { value: [{ id: 's1', subject: 'Re: Globex terms', toRecipients: [{ emailAddress: { name: 'Bob' } }, { emailAddress: { name: 'Cy' } }], sentDateTime: '2026-12-11T15:00:00Z' }] },
    });
    const ins = await mailIn(call, W, NO_MARKS);
    expect(ins.map((m) => [m.id, m.title, m.who[0], m.href])).toEqual([
      ['mail:m1', 'Ember launch notes', 'Ada', 'https://outlook.example.com/m1'],
      ['mail:m2', '(no subject)', 'alerts@example.com', undefined],
    ]);
    expect(asked[0]!.query!['$filter']).toBe('receivedDateTime ge 2026-12-11T06:00:00.000Z and receivedDateTime lt 2026-12-12T06:00:00.000Z');
    expect(asked[1]!.query).toEqual({ $skip: '1' });
    const out = await mailOut(call, W, NO_MARKS);
    expect(out).toEqual([{ id: 'sent:s1', kind: 'mail-out', at: '2026-12-11T15:00:00.000Z', title: 'Re: Globex terms', who: ['Bob', 'Cy'], people: 2 }]);
  });

  test('mail in reads the whole mailbox and marks where each went, who sent it, and what the person did with it', async () => {
    const mail = (id: string, from: string, folder: string, extra: object = {}): object => ({ id, subject: id, from: { emailAddress: { name: from.split('@')[0], address: from } }, receivedDateTime: '2026-12-11T14:00:00Z', parentFolderId: folder, ...extra });
    const { call } = recorded({
      '/v1.0/me/messages': {
        value: [
          mail('boss', 'sam@example.com', 'f-in', { importance: 'high', singleValueExtendedProperties: [{ id: 'Integer 0x1081', value: '102' }] }),
          mail('vendor', 'hal@globex.example', 'f-bin', { inferenceClassification: 'other' }),
          mail('kept', 'ada@sub.example.com', 'f-arc', { singleValueExtendedProperties: [{ id: 'Integer 0x1081', value: '104' }] }),
          mail('ruled', 'alerts@example.com', 'f-own'),
          mail('draft', 'user@example.com', 'f-drafts'),
        ],
      },
      '/v1.0/me/mailFolders/f-own': { displayName: 'Alerts' },
    });
    const folders = new Map([['f-in', 'inbox'], ['f-bin', 'deleteditems'], ['f-arc', 'archive'], ['f-drafts', 'drafts']] as const);
    const got = await mailIn(call, W, { folders, domains: new Set(['example.com']), manager: 'sam@example.com' });
    expect(got.map(({ id, outside, manager, important, other, answered, moved, folder }) => ({ id, outside, manager, important, other, answered, moved, folder }))).toEqual([
      { id: 'mail:boss', outside: undefined, manager: true, important: true, other: undefined, answered: 'replied', moved: undefined, folder: undefined },
      { id: 'mail:vendor', outside: true, manager: undefined, important: undefined, other: true, answered: undefined, moved: 'deleted', folder: undefined },
      { id: 'mail:kept', outside: undefined, manager: undefined, important: undefined, other: undefined, answered: 'forwarded', moved: 'archived', folder: undefined },
      { id: 'mail:ruled', outside: undefined, manager: undefined, important: undefined, other: undefined, answered: undefined, moved: 'filed', folder: 'Alerts' },
    ]);
  });

  test("a colleague on any of the organization's domains is inside; a person is told from an alert mailbox by the directory, on mail in and mail sent", async () => {
    const mail = (id: string, from: string): object => ({ id, subject: id, from: { emailAddress: { name: from.split('@')[0], address: from } }, receivedDateTime: '2026-12-11T14:00:00Z' });
    const { call, asked } = recorded({
      '/v1.0/organization': { value: [{ verifiedDomains: [{ name: 'Example.com' }, { name: 'initech.example' }] }] },
      '/v1.0/me/mailFolders/inbox/messages': { value: [mail('hr', 'ada@initech.example'), mail('team', 'bob@example.com'), mail('alerts', 'platform-alerts@example.com'), mail('group', 'ops-notices@example.com'), mail('vendor', 'hal@globex.example')] },
      '/v1.0/users': {
        value: [
          { id: '11111111-1111-1111-1111-111111111111', givenName: 'Ada', surname: 'Lovelace', mail: 'Ada@initech.example' },
          { id: '22222222-2222-2222-2222-222222222222', givenName: null, surname: 'Bob', mail: 'bob@example.com' },
          { id: '33333333-3333-3333-3333-333333333333', givenName: null, surname: null, mail: 'platform-alerts@example.com' },
        ],
      },
    });
    const domains = await domainsOf(call);
    expect([...domains]).toEqual(['example.com', 'initech.example']);
    const got = await mailIn(call, W, { folders: new Map(), domains });
    expect(got.map(({ id, outside, alert, photo }) => ({ id, outside, alert, photo }))).toEqual([
      { id: 'mail:hr', outside: undefined, alert: undefined, photo: '11111111-1111-1111-1111-111111111111' },
      { id: 'mail:team', outside: undefined, alert: undefined, photo: '22222222-2222-2222-2222-222222222222' },
      { id: 'mail:alerts', outside: undefined, alert: true, photo: undefined },
      { id: 'mail:group', outside: undefined, alert: true, photo: undefined },
      { id: 'mail:vendor', outside: true, alert: undefined, photo: undefined },
    ]);
    // The directory is asked only about inside senders, once.
    expect(asked.filter((a) => a.path === '/v1.0/users').map((a) => a.query!['$filter'])).toEqual(["mail in ('ada@initech.example','bob@example.com','platform-alerts@example.com','ops-notices@example.com')"]);
    // A sent mail shows its first recipient's face, goes to the manager when any recipient is, and outside when any recipient is.
    const to = (...a: string[]): object[] => a.map((address) => ({ emailAddress: { name: address.split('@')[0], address } }));
    const sentAt = '2026-12-11T15:00:00Z';
    const sent = recorded({
      '/v1.0/me/mailFolders/sentitems/messages': { value: [{ id: 'up', toRecipients: to('ada@initech.example', 'sam@example.com'), sentDateTime: sentAt }, { id: 'deal', toRecipients: to('hal@globex.example', 'bob@example.com'), sentDateTime: sentAt }] },
      '/v1.0/users': { value: [{ id: '11111111-1111-1111-1111-111111111111', givenName: 'Ada', surname: 'Lovelace', mail: 'ada@initech.example' }] },
    });
    const out = await mailOut(sent.call, W, { domains, manager: 'sam@example.com' });
    expect(out.map(({ id, outside, manager, photo }) => ({ id, outside, manager, photo }))).toEqual([
      { id: 'sent:up', outside: undefined, manager: true, photo: '11111111-1111-1111-1111-111111111111' },
      { id: 'sent:deal', outside: true, manager: undefined, photo: undefined },
    ]);
  });

  test("when the organization's domains or the directory cannot be read, no mail is marked outside or an alert", async () => {
    const mail = { id: 'hr', from: { emailAddress: { name: 'Ada', address: 'ada@initech.example' } }, receivedDateTime: '2026-12-11T14:00:00Z' };
    const { call, asked } = recorded({ '/v1.0/me/mailFolders/inbox/messages': { value: [mail] } });
    const domains = await domainsOf(call);
    expect(domains.size).toBe(0);
    const [got] = await mailIn(call, W, { folders: new Map(), domains });
    expect([got!.outside, got!.alert, got!.photo]).toEqual([undefined, undefined, undefined]);
    expect(asked.some((a) => a.path === '/v1.0/users')).toBe(false);
    const [inside] = await mailIn(call, W, { folders: new Map(), domains: new Set(['initech.example']) });
    expect([inside!.outside, inside!.alert, inside!.photo]).toEqual([undefined, undefined, undefined]);
  });

  test("an address with no domain is inside, and the organization's subdomains are its own", () => {
    const own = new Set(['example.com']);
    expect([outsideOf('/o=exchangelabs/cn=recipients/cn=ada', own), outsideOf('ada@mail.example.com', own), outsideOf('hal@globex.example', own), outsideOf('hal@globex.example', new Set())]).toEqual([false, false, true, false]);
  });

  test('a sent mail answers the newest mail of its conversation that came before it, and that mail names its answer', () => {
    const came = [
      { id: 'mail:a', kind: 'mail-in' as const, at: '2026-12-11T14:00:00Z', title: 'Terms', who: [], thread: 't1' },
      { id: 'mail:b', kind: 'mail-in' as const, at: '2026-12-11T14:30:00Z', title: 'Re: Terms', who: [], thread: 't1' },
      { id: 'mail:c', kind: 'mail-in' as const, at: '2026-12-11T16:00:00Z', title: 'Re: Terms', who: [], thread: 't1' },
    ];
    const sent = [{ id: 'sent:s', kind: 'mail-out' as const, at: '2026-12-11T15:00:00Z', title: 'Re: Terms', who: [], thread: 't1' }];
    const got = pairReplies(came, sent);
    expect(got.sent).toEqual([{ id: 'sent:s', kind: 'mail-out', at: '2026-12-11T15:00:00Z', title: 'Re: Terms', who: [], replyTo: 'mail:b' }]);
    expect(got.came.map((c) => [c.id, c.answer, c.answered, 'thread' in c])).toEqual([
      ['mail:a', undefined, undefined, false],
      ['mail:b', 'sent:s', 'replied', false],
      ['mail:c', undefined, undefined, false],
    ]);
  });

  test('a meeting says the app it is joined on, from its online meeting or a link in its place or its words', () => {
    expect(joinOf({ id: 'a', isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness', onlineMeeting: { joinUrl: JOIN } })).toEqual({ joins: 'teams', join: JOIN });
    expect(joinOf({ id: 'b', location: { displayName: 'https://globex.zoom.us/j/812' } })).toEqual({ joins: 'zoom', join: 'https://globex.zoom.us/j/812' });
    expect(joinOf({ id: 'c', bodyPreview: 'Join at https://meet.google.com/abc-defg-hij today' })).toEqual({ joins: 'meet', join: 'https://meet.google.com/abc-defg-hij' });
    expect(joinOf({ id: 'd', onlineMeetingUrl: 'https://rooms.example.com/42' })).toEqual({ joins: 'link', join: 'https://rooms.example.com/42' });
    expect(joinOf({ id: 'e', location: { displayName: 'Room 4' } })).toBeUndefined();
  });

  test('the calendar tells a meeting from an entry, says how each shows the time, and a ready transcript costs no call the next time', async () => {
    const events = {
      value: [
        { id: 'e1', subject: 'Ember design review', start: { dateTime: '2026-12-11T19:00:00.0000000' }, end: { dateTime: '2026-12-11T20:00:00.0000000' }, showAs: 'busy', isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness', onlineMeeting: { joinUrl: JOIN }, organizer: { emailAddress: { name: 'Dee' } }, attendees: [{ emailAddress: { name: 'Eve' } }, { emailAddress: { name: 'Dee' } }], responseStatus: { response: 'accepted' }, webLink: 'https://outlook.example.com/e1' },
        { id: 'e2', subject: 'Declined sync', start: { dateTime: '2026-12-11T16:00:00' }, end: { dateTime: '2026-12-11T16:30:00' }, responseStatus: { response: 'declined' } },
        { id: 'e3', subject: 'Holiday', start: { dateTime: '2026-12-11T00:00:00' }, end: { dateTime: '2026-12-12T00:00:00' }, isAllDay: true, showAs: 'free' },
        { id: 'e4', subject: 'Sick time', start: { dateTime: '2026-12-11T13:00:00' }, end: { dateTime: '2026-12-11T21:00:00' }, showAs: 'oof', organizer: { emailAddress: { name: 'Payroll', address: 'payroll@example.com' } }, attendees: [{ emailAddress: { name: 'Sam', address: 'user@example.com' } }] },
        { id: 'e5', subject: 'Vendor review', start: { dateTime: '2026-12-11T17:00:00' }, end: { dateTime: '2026-12-11T18:00:00' }, showAs: 'tentative', location: { displayName: 'https://globex.zoom.us/j/812' }, attendees: [{ emailAddress: { name: 'Hal', address: 'hal@globex.example' } }] },
        { id: 'e6', subject: 'FYI invite', start: { dateTime: '2026-12-11T18:00:00' }, end: { dateTime: '2026-12-11T18:30:00' }, showAs: 'free', attendees: [{ emailAddress: { name: 'Hal', address: 'hal@globex.example' } }] },
      ],
    };
    const { call, asked } = recorded({ '/v1.0/me/calendarView': events, '/v1.0/me/onlineMeetings': { value: [{ id: 'om1' }] }, '/v1.0/me/onlineMeetings/om1/transcripts': { value: [{ id: 't1', createdDateTime: '2026-12-11T20:03:00Z' }] } });
    const got = await calendar(call, W, NOW, ME);
    expect(got.map((m) => [m.kind, m.title, m.at, m.end, m.show, m.joins, m.transcript, m.who, m.href, m.allDay])).toEqual([
      ['meeting', 'Ember design review', '2026-12-11T19:00:00.000Z', '2026-12-11T20:00:00.000Z', 'busy', 'teams', 'ready', ['Dee', 'Eve'], 'https://outlook.example.com/e1', undefined],
      ['entry', 'Holiday', '2026-12-11T06:00:00.000Z', '2026-12-12T06:00:00.000Z', 'free', undefined, undefined, [], undefined, true],
      ['entry', 'Sick time', '2026-12-11T13:00:00.000Z', '2026-12-11T21:00:00.000Z', 'oof', undefined, undefined, ['Payroll'], undefined, undefined],
      ['meeting', 'Vendor review', '2026-12-11T17:00:00.000Z', '2026-12-11T18:00:00.000Z', 'tentative', 'zoom', undefined, ['Hal'], undefined, undefined],
    ]);
    expect(got[0]!.join).toBe(JOIN);
    const before = asked.length;
    await calendar(call, W, NOW, ME);
    expect(asked.slice(before).map((a) => a.path)).toEqual(['/v1.0/me/calendarView']);
  });

  test("a meeting's faces line up with who it names, leaving out the person by any address their mailbox holds and its room, and a face that is no colleague's is null", async () => {
    const at = (address: string, name: string, type?: string): object => ({ emailAddress: { name, address }, ...(type ? { type } : {}) });
    const { call, asked } = recorded({
      '/v1.0/me/calendarView': { value: [{ id: 'e7', subject: 'Ember planning', start: { dateTime: '2026-12-11T15:00:00' }, end: { dateTime: '2026-12-11T15:30:00' }, isOnlineMeeting: true, onlineMeetingProvider: 'teamsForBusiness', onlineMeeting: { joinUrl: JOIN }, organizer: at('user@example.com', 'Sam'), attendees: [at('room-4@example.com', 'Room 4', 'resource'), at('sam@legacy.example', 'Sam'), at('hal@globex.example', 'Hal'), at('ada@example.com', 'Ada'), at('team@example.com', 'Team'), at('bob@example.com', 'Bob')] }] },
      '/v1.0/users': { value: [{ id: '11111111-1111-1111-1111-111111111111', givenName: 'Ada', surname: 'Lovelace', mail: 'ada@example.com' }, { id: '22222222-2222-2222-2222-222222222222', mail: 'team@example.com' }] },
      '/v1.0/me': { id: '33333333-3333-3333-3333-333333333333', mail: 'user@example.com', proxyAddresses: ['SMTP:user@example.com', 'smtp:sam@legacy.example', 'X500:/o=Initech'] },
    });
    const [m] = await calendar(call, W, Date.parse('2026-12-11T14:00:00Z'), await selfOf(call, 'user@example.com'), new Set(['example.com']));
    expect([m!.who, m!.people, m!.faces]).toEqual([['Hal', 'Ada', 'Team', 'Bob'], 5, [null, '11111111-1111-1111-1111-111111111111', null]]);
    expect(asked.filter((x) => x.path === '/v1.0/users').map((x) => x.query!['$filter'])).toEqual(["mail in ('ada@example.com','team@example.com')"]);
  });

  test("a sitting of a recurring meeting opens its own transcript, never an older sitting's", async () => {
    const { call } = recorded({
      '/v1.0/me/onlineMeetings': { value: [{ id: 'om3' }] },
      '/v1.0/me/onlineMeetings/om3/transcripts': { value: [{ id: 'last-week', createdDateTime: '2026-12-04T19:02:00Z' }, { id: 'today', createdDateTime: '2026-12-11T19:02:00Z' }, { id: 'later', createdDateTime: '2026-12-11T19:40:00Z' }] },
    });
    expect(await transcriptOf(call, JOIN, '2026-12-11T19:00:00Z', '2026-12-11T20:00:00Z', NOW)).toEqual({ state: 'ready', ref: 'om3/today' });
    expect(await transcriptOf(call, JOIN, '2026-12-04T19:00:00Z', '2026-12-04T20:00:00Z', NOW)).toEqual({ state: 'ready', ref: 'om3/last-week' });
    expect(await transcriptOf(call, JOIN, '2026-12-10T19:00:00Z', '2026-12-10T20:00:00Z', NOW)).toEqual({ state: 'none' });
  });

  test('a meeting with no transcript waits while Teams may still post one, and reads not recorded after', async () => {
    const { call } = recorded({ '/v1.0/me/onlineMeetings': { value: [{ id: 'om2' }] }, '/v1.0/me/onlineMeetings/om2/transcripts': { value: [] } });
    expect(await transcriptOf(call, JOIN, '2026-12-11T17:00:00Z', '2026-12-11T21:30:00Z', NOW)).toEqual({ state: 'waiting' });
    expect(await transcriptOf(call, JOIN, '2026-12-11T17:00:00Z', '2026-12-11T18:00:00Z', NOW)).toEqual({ state: 'none' });
    expect(await transcriptOf(call, JOIN, '2026-12-11T17:00:00Z', '2026-12-11T22:00:00Z', NOW)).toEqual({ state: 'waiting' });
    // Meetings a person's tools cannot read leave a meeting without a transcript state.
    expect(await transcriptOf(recorded({}).call, `${JOIN}/other`, '2026-12-11T17:00:00Z', '2026-12-11T18:00:00Z', NOW)).toBeUndefined();
  });

  test("calls come from the call-ended events in the person's recent chats, never a meeting's", async () => {
    const { call } = recorded({
      '/v1.0/me/chats': {
        value: [
          { id: 'c1', chatType: 'oneOnOne', webUrl: 'https://teams.example.com/c1', lastMessagePreview: { createdDateTime: '2026-12-11T18:00:00Z' }, members: [{ displayName: 'Sam Sample', email: 'user@example.com', userId: 'u-me' }, { displayName: 'Hal', email: 'hal@example.com', userId: 'u-hal' }] },
          { id: 'c2', chatType: 'meeting', lastMessagePreview: { createdDateTime: '2026-12-11T18:00:00Z' } },
          { id: 'c3', chatType: 'group', lastMessagePreview: { createdDateTime: '2026-12-10T18:00:00Z' } },
        ],
      },
      '/v1.0/me/chats/c1/messages': {
        value: [
          { id: 'x1', createdDateTime: '2026-12-11T17:12:00Z', messageType: 'systemEventMessage', eventDetail: { '@odata.type': '#microsoft.graph.callEndedEventMessageDetail', callDuration: 'PT12M', callEventType: 'call', initiator: { user: { id: 'u-me' } }, callParticipants: [{ participant: { user: { id: 'u-me', displayName: 'Sam Sample' } } }, { participant: { user: { id: 'u-hal', displayName: 'Hal' } } }] } },
          { id: 'x2', createdDateTime: '2026-12-11T17:20:00Z', messageType: 'message' },
        ],
      },
    });
    expect(await calls(call, W, ME)).toEqual([{ id: 'call:x1', kind: 'call', at: '2026-12-11T17:00:00.000Z', end: '2026-12-11T17:12:00.000Z', title: 'Hal', who: ['Hal'], people: 2, dir: 'out', href: 'https://teams.example.com/c1' }]);
  });

  test('a call length reads as Teams writes it', () => {
    expect([durationMs('PT1H2M3S'), durationMs('PT45.5S'), durationMs('P1DT1H'), durationMs(undefined)]).toEqual([3_723_000, 45_500, 90_000_000, 0]);
  });
});
