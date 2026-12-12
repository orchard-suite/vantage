import { beforeEach, describe, expect, test } from 'bun:test';
import type { DayWindow, ProductAnswer, ProductCall } from '../activity.ts';
import { calls, durationMs, forgetMeetings, mailIn, mailOut, meetings, transcriptOf } from './microsoft.ts';

const W: DayWindow = { day: '2026-12-11', start: new Date('2026-12-11T06:00:00Z'), end: new Date('2026-12-12T06:00:00Z') };
const NOW = Date.parse('2026-12-11T21:40:00Z');
const JOIN = 'https://teams.example.com/l/meetup-join/ember';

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

beforeEach(forgetMeetings);

describe('the Microsoft 365 source', () => {
  test('mail in and sent read the day from the inbox and the sent folder, following a next page', async () => {
    const { call, asked } = recorded({
      '/v1.0/me/mailFolders/inbox/messages': { value: [{ id: 'm1', subject: 'Ember launch notes', from: { emailAddress: { name: 'Ada', address: 'ada@example.com' } }, receivedDateTime: '2026-12-11T14:02:00Z', webLink: 'https://outlook.example.com/m1' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/page2?$skip=1' },
      '/v1.0/me/mailFolders/inbox/messages/page2': { value: [{ id: 'm2', from: { emailAddress: { address: 'alerts@example.com' } }, receivedDateTime: '2026-12-11T14:05:00Z' }] },
      '/v1.0/me/mailFolders/sentitems/messages': { value: [{ id: 's1', subject: 'Re: Globex terms', toRecipients: [{ emailAddress: { name: 'Bob' } }, { emailAddress: { name: 'Cy' } }], sentDateTime: '2026-12-11T15:00:00Z' }] },
    });
    const ins = await mailIn(call, W);
    expect(ins.map((m) => [m.id, m.title, m.who[0], m.href])).toEqual([
      ['mail:m1', 'Ember launch notes', 'Ada', 'https://outlook.example.com/m1'],
      ['mail:m2', '(no subject)', 'alerts@example.com', undefined],
    ]);
    expect(asked[0]!.query!['$filter']).toBe('receivedDateTime ge 2026-12-11T06:00:00.000Z and receivedDateTime lt 2026-12-12T06:00:00.000Z');
    expect(asked[1]!.query).toEqual({ $skip: '1' });
    const out = await mailOut(call, W);
    expect(out).toEqual([{ id: 'sent:s1', kind: 'mail-out', at: '2026-12-11T15:00:00.000Z', title: 'Re: Globex terms', who: ['Bob', 'Cy'], people: 2 }]);
  });

  test('a meeting says where its transcript is, and a ready one costs no call the next time', async () => {
    const events = {
      value: [
        { id: 'e1', subject: 'Ember design review', start: { dateTime: '2026-12-11T19:00:00.0000000' }, end: { dateTime: '2026-12-11T20:00:00.0000000' }, isOnlineMeeting: true, onlineMeeting: { joinUrl: JOIN }, organizer: { emailAddress: { name: 'Dee' } }, attendees: [{ emailAddress: { name: 'Eve' } }, { emailAddress: { name: 'Dee' } }], responseStatus: { response: 'accepted' } },
        { id: 'e2', subject: 'Declined sync', start: { dateTime: '2026-12-11T16:00:00' }, end: { dateTime: '2026-12-11T16:30:00' }, responseStatus: { response: 'declined' } },
        { id: 'e3', subject: 'Focus', start: { dateTime: '2026-12-11T00:00:00' }, end: { dateTime: '2026-12-12T00:00:00' }, isAllDay: true },
        { id: 'e4', subject: 'Comet standup', start: { dateTime: '2026-12-11T15:30:00' }, end: { dateTime: '2026-12-11T15:45:00' }, webLink: 'https://outlook.example.com/e4' },
      ],
    };
    const { call, asked } = recorded({ '/v1.0/me/calendarView': events, '/v1.0/me/onlineMeetings': { value: [{ id: 'om1' }] }, '/v1.0/me/onlineMeetings/om1/transcripts': { value: [{ id: 't1', createdDateTime: '2026-12-11T20:03:00Z' }] } });
    const got = await meetings(call, W, NOW);
    expect(got.map((m) => [m.title, m.at, m.end, m.transcript, m.transcriptRef, m.who, m.href])).toEqual([
      ['Ember design review', '2026-12-11T19:00:00.000Z', '2026-12-11T20:00:00.000Z', 'ready', 'om1/t1', ['Dee', 'Eve'], JOIN],
      ['Comet standup', '2026-12-11T15:30:00.000Z', '2026-12-11T15:45:00.000Z', undefined, undefined, ['someone'], 'https://outlook.example.com/e4'],
    ]);
    const before = asked.length;
    await meetings(call, W, NOW);
    expect(asked.slice(before).map((a) => a.path)).toEqual(['/v1.0/me/calendarView']);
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
    expect(await calls(call, W, 'user@example.com')).toEqual([{ id: 'call:x1', kind: 'call', at: '2026-12-11T17:00:00.000Z', end: '2026-12-11T17:12:00.000Z', title: 'Hal', who: ['Hal'], people: 2, dir: 'out', href: 'https://teams.example.com/c1' }]);
  });

  test('a call length reads as Teams writes it', () => {
    expect([durationMs('PT1H2M3S'), durationMs('PT45.5S'), durationMs('P1DT1H'), durationMs(undefined)]).toEqual([3_723_000, 45_500, 90_000_000, 0]);
  });
});
