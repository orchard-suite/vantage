/**
 * Whose voice and whose cards they are (VAN-5096, VAN-5097): an agent only
 * suggests, a person changes only their own and a team's owner the team's,
 * nothing brought in or suggested overwrites what somebody wrote, and a
 * study keeps counts and links, never a message.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { RUN_HEADER } from '@vantage/mcp';
import { readPrefs } from '../prefs/repo.ts';
import { forgetTeams } from '../day/sources/microsoft-teams.ts';
import { RUNNER, seeded } from '../jobs/fixture.ts';
import { tell } from '../templates/fixture.ts';
import { cardsThing, writeCards } from '../cards/text.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { bringIn } from './bring.ts';
import { goesOut } from './message.ts';
import { chooseGroup, PERSON_START, placePerson, type PersonVoice } from './model.ts';
import { askStudy, studyOf } from './study.ts';
import { workStudy } from './study-run.ts';
import { personVoice, type Owner } from './store.ts';
import { openSuggestions, suggest, type Suggested } from './suggestions.ts';
import { alike, looksWritten, madeOf, mostlyWritten, shiftIn, sortSent, withoutSignature, type Sent } from './sorting.ts';
import { suggestedBy, voiceThing, writeVoice } from './text.ts';

const GATE = 'https://runtime-gate.example.com';
const GRAPH = 'graph.microsoft.com';

/** The floor, with each person signed in at a browser as well as through a token of theirs. */
async function floor() {
  const s = await seeded({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }), AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'key-1' });
  const origin = new URL(s.t.ctx.config.PUBLIC_URL).origin;
  const as = (who: string) => (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: { 'x-forwarded-user': who, origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const token = (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: s.ada.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const me: Owner = { kind: 'person', userId: s.ada.principal.userId };
  const live = () => personVoice(s.t.ctx.db, DEFAULT_ORG, s.ada.principal.userId);
  return { ...s, adaAt: as('ada'), bobAt: as('bob'), token, me, live };
}
const VOICE: PersonVoice = { ...PERSON_START, rules: ['Short sentences'], text: 'Say it once.' };
const CHANGE: Suggested = { kind: 'change', section: 'text', body: { title: 'Say it once', before: 'Say it once.', after: 'Say it once, then stop.' } };

describe('a voice and the cards', () => {
  test('are changed by their person signed in, never by a token or an agent, whose write only waits as a suggestion', async () => {
    const f = await floor();
    expect((await f.adaAt('PUT', '/me/sprout/voice', { voice: VOICE, base: 0 })).status).toBe(200);
    expect((await f.token('PUT', '/me/sprout/voice', { voice: { ...VOICE, text: 'Shout.' }, base: 1 })).status).toBe(403);
    expect((await f.token('PUT', '/me/sprout/cards/about', { answers: { role: 'Runs the shop' } })).status).toBe(403);
    expect((await f.token('PUT', '/admin/sprout-form', { off: ['mail'], questions: [], everyone: [] })).status).toBe(403);
    // No conversation of theirs behind the call: an agent may not even suggest, nor fill a card in.
    const agent = f.ada.principal;
    const read = await voiceThing(f.t.ctx, agent, '@me');
    await expect(writeVoice(f.t.ctx, agent, '@me', read.text.replace('Say it once.', 'Shout.'))).rejects.toThrow('a conversation they are in');
    await expect(writeCards(f.t.ctx, agent, 'about', (await cardsThing(f.t.ctx, agent, 'about')).text)).rejects.toThrow('in a Sprout conversation they are in');
    // The person's own write to the address waits for them too.
    const person = { ...agent, via: 'proxy' as const };
    expect((await writeVoice(f.t.ctx, person, '@me', read.text.replace('Say it once.', 'Shout.'))).status).toBe('saved');
    expect((await f.live()).voice.text).toBe('Say it once.');
    const [s] = await openSuggestions(f.t.ctx.db, DEFAULT_ORG, f.me, VOICE);
    expect(s!.body).toMatchObject({ before: 'Say it once.', after: 'Shout.' });
    // Another person's suggestion is not there for anybody else, and a token settles none.
    expect((await f.bobAt('POST', `/me/sprout/voice/suggestions/${s!.id}`, { take: true })).status).toBe(404);
    expect((await f.token('POST', `/me/sprout/voice/suggestions/${s!.id}`, { take: true })).status).toBe(403);
    expect((await f.adaAt('POST', `/me/sprout/voice/suggestions/${s!.id}`, { take: true })).status).toBe(200);
    expect((await f.live()).voice.text).toBe('Shout.');
  });

  test("a card is filled in from a chat on the person's own machine, and never from another session or another person's", async () => {
    const f = await floor();
    const { db } = f.t.ctx;
    const ada = f.ada.principal;
    await db.query("insert into sprout_conversation_rows (id, org_id, user_id, seq, host) values ('cnv-own', $1, $2, 1, 'laptop')", [ada.orgId, ada.userId]);
    await db.query("insert into sprout_hosted (conversation_id, state, session) values ('cnv-own', 'open', 'thread-1')");
    await db.query(`insert into sprout_events (conversation_id, seq, body) values ('cnv-own', 1, '{"kind":"sent"}')`);
    const run = (id: string, who: string, thread: string) => db.query('insert into runs (org_id, id, user_id, started_at, last_at, seat) values ($1, $2, $3, now(), now(), $4)', [ada.orgId, id, who, JSON.stringify({ app: 't3', machine: 'laptop', session: id, thread })]);
    await run('own', ada.userId, 'thread-1');
    await run('other', ada.userId, 'thread-2');
    await run('bobs', f.bob.principal.userId, 'thread-1');
    const { text } = await cardsThing(f.t.ctx, ada, 'about');
    const write = async (who: typeof f.ada, id: string) => {
      const r = await f.t.app.request('/mcp', { method: 'POST', headers: { ...who.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream', [RUN_HEADER]: id }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vantage_write', arguments: { address: 'instructions/@me/cards/about', text: text.replace('answers: {}', 'answers: { role: Runs the shop }') } } }) });
      return r.text();
    };
    for (const [who, id] of [[f.ada, 'other'], [f.bob, 'bobs']] as const) expect(await write(who, id)).toContain('in a Sprout conversation they are in');
    expect((await readPrefs(db, ada.userId))['sprout.cards']).toEqual({});
    await write(f.ada, 'own');
    expect((await readPrefs(db, ada.userId))['sprout.cards']).toMatchObject({ about: { role: 'Runs the shop' } });
  });

  test("a team's voice is changed by its space's owner, not by a member, and is read by neither a stranger", async () => {
    const f = await floor();
    const voice = { sound: 'Plain and sure.', never: '', kinds: { docs: '', blog: '', news: '' }, styles: [{ id: 'release-note', name: 'Release note', when: '', text: 'Lead with what is new.' }] };
    expect((await f.bobAt('PUT', '/workspaces/shop-floor/voice', { voice, base: 0 })).status).toBe(403);
    expect((await f.adaAt('PUT', '/workspaces/shop-floor/voice', { voice, base: 0 })).status).toBe(200);
    expect((await f.bobAt('POST', '/workspaces/shop-floor/voice/study', {})).status).toBe(403);
    expect((await f.bobAt('PUT', '/admin/voice', { voice, base: 0 })).status).toBe(403);
    expect((await voiceThing(f.t.ctx, f.bob.principal, 'shop-floor/docs')).text).toContain('Plain and sure.');
    expect((await voiceThing(f.t.ctx, f.bob.principal, 'shop-floor/style/release-note')).text).toContain('Lead with what is new.');
    await expect(voiceThing(f.t.ctx, f.cy.principal, 'shop-floor/docs')).rejects.toThrow();
    await expect(voiceThing(f.t.ctx, f.cy.principal, 'shop-floor/style/release-note')).rejects.toThrow();
  });

  test('an old page that is saved over a newer voice is refused, and a taken suggestion whose words moved on changes nothing', async () => {
    const f = await floor();
    await f.adaAt('PUT', '/me/sprout/voice', { voice: VOICE, base: 0 });
    await suggest(f.t.ctx.db, DEFAULT_ORG, f.me, 'study', [CHANGE]);
    await f.adaAt('PUT', '/me/sprout/voice', { voice: { ...VOICE, text: 'Say it twice.' }, base: 1 });
    expect((await f.adaAt('PUT', '/me/sprout/voice', { voice: VOICE, base: 1 })).status).toBe(409);
    const [s] = await openSuggestions(f.t.ctx.db, DEFAULT_ORG, f.me, VOICE);
    expect((await f.adaAt('POST', `/me/sprout/voice/suggestions/${s!.id}`, { take: true })).status).toBe(409);
    expect((await f.live()).voice.text).toBe('Say it twice.');
    expect((await f.adaAt('POST', '/me/sprout/voice/versions/1/restore', {})).status).toBe(200);
    expect((await f.live()).voice.text).toBe('Say it once.');
  });

  test('a suggestion turned down is never made again', async () => {
    const f = await floor();
    await f.adaAt('PUT', '/me/sprout/voice', { voice: VOICE, base: 0 });
    expect(await suggest(f.t.ctx.db, DEFAULT_ORG, f.me, 'study', [CHANGE, CHANGE])).toBe(1);
    const [s] = await openSuggestions(f.t.ctx.db, DEFAULT_ORG, f.me, VOICE);
    await f.adaAt('POST', `/me/sprout/voice/suggestions/${s!.id}`, { take: false, said: 'I like the pause.' });
    expect(await suggest(f.t.ctx.db, DEFAULT_ORG, f.me, 'study', [CHANGE])).toBe(0);
  });

  test('what is brought in goes in whole while the voice says nothing, and only as suggestions after', async () => {
    const f = await floor();
    const ada = { ...f.ada.principal, via: 'proxy' as const };
    const answer = { changes: [{ section: 'text', title: 'Open warm', before: '', after: 'Open with a thank you.', seen: ['t1'] }] };
    const ask: ReadAsk = async () => ({ text: JSON.stringify(answer), model: 'claude-model', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } });
    expect(await bringIn(f.t.ctx, ada, f.me, { text: 'My whole profile.', as: 'profile' }, ask)).toEqual({ version: 1 });
    expect(await bringIn(f.t.ctx, ada, f.me, { text: 'Another profile.', as: 'profile' }, ask)).toEqual({ asks: 1 });
    expect((await f.live()).voice.text).toBe('My whole profile.');
  });

  test('taking back one card leaves what changed on the others since', async () => {
    const f = await floor();
    const v = (await f.adaAt('PUT', '/me/sprout/cards/mail', { answers: { noise: 'Parking mail' } })).body['version'] as number;
    await f.adaAt('PUT', '/me/sprout/cards/about', { answers: { role: 'Runs the shop floor' } });
    expect((await f.adaAt('POST', '/me/sprout/cards/mail/undo', { version: v })).status).toBe(200);
    expect((await readPrefs(f.t.ctx.db, f.ada.principal.userId))['sprout.cards']).toEqual({ about: { role: 'Runs the shop floor' } });
  });
});

const PHRASE = 'zebra pallet';
const DAY = 86_400_000;

/** A gate whose mail tool answers a made-up mailbox: 80 mails to a colleague, a third of them to a leader too, and a chat. */
function mailbox(f: Awaited<ReturnType<typeof floor>>, now: Date) {
  const template = { name: 'mail', title: 'mail', version: 3, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' };
  const mails = Array.from({ length: 80 }, (_, i) => ({
    id: `m${i}`,
    subject: `${PHRASE} ${i}`,
    sentDateTime: new Date(now.getTime() - i * 2 * DAY - 3_600_000).toISOString(),
    uniqueBody: { content: `<p>Pallet ${i} is in. The ${PHRASE} waits on dock ${i % 7}.</p>` },
    toRecipients: [{ emailAddress: { name: 'Bob', address: 'bob@example.com' } }],
    ccRecipients: i % 3 ? [] : [{ emailAddress: { name: 'Dee', address: 'dee@example.com' } }],
    webLink: `https://mail.example.com/m${i}`,
  }));
  const asked: string[] = [];
  f.net.also = (c) => {
    if (c.url === 'https://runtime-events.example.com/v1/live' && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `secret-of-${session}`, until: '2099-01-01T00:00:00Z', grant: true, tools: [{ id: 'mail.read', tier: 'person', product: GRAPH }, { id: 'mail.send', tier: 'person', product: GRAPH, changes: true }], skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    if (c.method === 'DELETE') return Response.json({ ended: true });
    if (!c.url.startsWith(`${GATE}/tools/`)) return undefined;
    asked.push(c.url);
    const { path, query = {} } = (JSON.parse(c.body ?? '{}') as { inputs: { path: string; query?: Record<string, string> } }).inputs;
    const answer = (value: unknown) => Response.json({ state: 'succeeded', text: `200 OK\n${JSON.stringify(value)}` });
    if (path === '/v1.0/me/mailFolders/sentitems/messages') {
      const [, from, to] = /ge (\S+) and sentDateTime lt (\S+)/.exec(query['$filter'] ?? '') ?? [];
      const list = from ? mails.filter((m) => m.sentDateTime >= from && m.sentDateTime < to!) : [...mails].reverse();
      return answer({ value: list.slice(0, Number(query['$top'])) });
    }
    if (path === '/v1.0/users') return answer({ value: [{ mail: 'dee.lane@example.com', userPrincipalName: 'dee@example.com', jobTitle: 'Vice President, Stores', proxyAddresses: ['SMTP:dee.lane@example.com', 'smtp:dee@example.com'] }] });
    if (path === '/v1.0/me') return answer({ id: 'ada-id', mail: 'ada@example.com' });
    return answer({ value: [] });
  };
  return { asked, on: async () => { await tell(f.t.ctx, DEFAULT_ORG, template); expect(await f.token('PUT', '/switches/mail', { on: true, version: 3 })).toMatchObject({ status: 200 }); } };
}

describe('a study of what a person sent', () => {
  afterEach(() => forgetTeams());

  test('sorts it by who it went to, writes a first draft, and keeps no word of any message', async () => {
    const f = await floor();
    const now = new Date();
    const box = mailbox(f, now);
    await box.on();
    const ada = { ...f.ada.principal, via: 'proxy' as const };
    const first = await askStudy(f.t.ctx, ada, f.me);
    expect((await askStudy(f.t.ctx, ada, f.me)).id).toBe(first.id);
    const prompts: string[] = [];
    const ask: ReadAsk = async (r) => {
      prompts.push(r.prompt);
      const seen = [...r.prompt.matchAll(/<message id="(m\d+)"/g)].map((m) => m[1]!);
      // One change it saw, one it made up a message for, and one in a part of the voice that is not there.
      const changes = [{ section: 'text', title: 'Says it short', before: '', after: 'One or two short lines.', seen }, { section: 'text', title: 'Made up', before: '', after: 'Sign with love.', seen: ['m900', 'm901', 'm902'] }, { section: 'group:nobody', title: 'Nowhere', before: '', after: 'Sing.', seen }];
      return { text: `Here: ${JSON.stringify({ changes, dials: {} })}`, model: 'claude-model', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } };
    };
    expect(await workStudy(f.t.ctx, ask)).toBe(true);
    const study = (await studyOf(f.t.ctx.db, DEFAULT_ORG, f.me))!;
    expect(study).toMatchObject({ state: 'done', found: { mail: 80, draft: true, made: { typed: 80 } } });
    // Dee's title puts the mail they are copied on with the leaders.
    expect(study.found!.groups.map((g) => [g.id, g.count, g.clear])).toEqual([['peers', 0, false], ['leaders', 27, false], ['everyone', 53, false]]);
    expect((await f.live()).voice.text).toBe('- One or two short lines.');
    // The messages were read by the model, through the one tool that only reads, and are nowhere in the database after.
    expect(prompts.join()).toContain(PHRASE);
    expect(box.asked.some((u) => u.includes('mail.send'))).toBe(false);
    const tables = await f.t.ctx.db.query<{ name: string }>("select quote_ident(table_name) as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    for (const { name } of tables) expect([name, (await f.t.ctx.db.query<{ n: number }>(`select count(*)::int as n from ${name} x where x::text like $1`, [`%${PHRASE}%`]))[0]!.n]).toEqual([name, 0]);
  });

  test('one that cannot read their mail ends and says why, and changes nothing', async () => {
    const f = await floor();
    const ada = { ...f.ada.principal, via: 'proxy' as const };
    await askStudy(f.t.ctx, ada, f.me);
    await workStudy(f.t.ctx, async () => { throw new Error('never asked'); });
    expect(await studyOf(f.t.ctx.db, DEFAULT_ORG, f.me)).toMatchObject({ state: 'failed', error: expect.stringContaining('no way to read your mail') });
    expect((await f.live()).version).toBe(0);
  });
});

describe('how a message sorts', () => {
  const sent = (words: string, at = '2026-05-04T10:00:00.000Z', channel: Sent['channel'] = 'email'): Sent => ({ id: at + words.length, channel, at, words, readers: [{ address: 'bob@example.com' }] });

  test('by the draft it began as, and by the lines an assistant writes', () => {
    const draft = { at: '2026-05-04T09:00:00.000Z', words: 'Hi Bob, the rollout moves to March 10 because two sites need new wiring first. The budget does not change at all.' };
    const list = sortSent([sent(draft.words), sent('The rollout moves to March 10 because two sites need new wiring first. Ask me Friday.'), sent('Lunch at noon, the usual place?'), sent('I wanted to reach out about the wiring. Please do not hesitate to contact me with any questions.')], [draft]);
    expect(list.map((m) => m.how)).toEqual(['asis', 'edited', 'typed', 'ai']);
    // One stock line is chance.
    expect(looksWritten('Happy to help, and it is worth noting the dock is shut.')).toBe(false);
    expect(alike('one two three four', 'nine ten eleven twelve')).toBe(0);
  });

  test("a mail's signature is not the person's voice", () => {
    const list = Array.from({ length: 8 }, (_, i) => sent(`Pallet ${i} is in.\nAda Example\nStore systems, 555 0100`));
    expect(withoutSignature(list).map((m) => m.words)).toEqual(Array.from({ length: 8 }, (_, i) => `Pallet ${i} is in.`));
  });

  test('as their own voice when an assistant writes most of what they send', () => {
    expect(mostlyWritten({ edited: 2, typed: 8, asis: 10, ai: 12 })).toBe(true);
    expect(mostlyWritten({ edited: 2, typed: 20, asis: 5, ai: 5 })).toBe(false);
    expect(madeOf([]).typed).toBe(0);
  });

  test('to one change of voice that stayed, never one odd month', () => {
    const month = (m: number, words: number) => Array.from({ length: 25 }, (_, i) => ({ ...sent('word '.repeat(words).trim(), new Date(Date.UTC(2026, m, 1 + i)).toISOString()), how: 'typed' as const }));
    expect(shiftIn([0, 1, 2, 3, 4, 5].flatMap((m) => month(m, m < 3 ? 80 : 20)))).toMatchObject({ from: '2026-04', line: 'Your mail got shorter, and it stayed that way.' });
    expect(shiftIn([0, 1, 2, 3, 4, 5].flatMap((m) => month(m, m === 2 ? 20 : 80)))).toBeUndefined();
  });
});

test('a message goes in the most careful voice of the people on it, and a person placed by name stays where they are', () => {
  const v: PersonVoice = { ...PERSON_START, groups: PERSON_START.groups.map((g) => (g.id === 'peers' ? { ...g, people: [{ name: 'Cy', email: 'cy@example.com' }] } : g)) };
  const group = (...readers: Parameters<typeof chooseGroup>[1]) => chooseGroup(v, readers).group.id;
  expect(group({ address: 'cy@example.com', title: 'Vice President' })).toBe('peers');
  expect(group({ address: 'cy@example.com' }, { address: 'dee@example.com', title: 'VP, Stores', copied: true })).toBe('leaders');
  expect(group({ address: 'cy@example.com' }, { address: 'eve@example.com', title: 'Store manager' })).toBe('everyone');
  // Mail to the other of a person's two addresses reaches the same person, and moving them moves both.
  const other = { address: 'cy.moss@example.com', also: ['cy.moss@example.com', 'cy@example.com'] };
  expect(group(other)).toBe('peers');
  expect(placePerson(v, { name: 'Cy', email: other.address }, 'leaders', other.also).groups.map((g) => g.people.length)).toEqual([0, 1, 0]);
});

test("a message sent through a tool server is known for one, whatever path carries the call, so its voice is checked", () => {
  const act = (name: string, inputs: Record<string, unknown>) => ({ method: 'POST', path: '/teams/v1/mcp', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: inputs } } });
  expect(goesOut('teams-send', act('send_chat_message', { chat_id: '48:notes', body: 'Moved to 2 PM.' }))).toEqual({ kind: 'message', channel: 'teams', readers: [] });
  expect(goesOut('mail-send', act('send_email', { to: ['Bob@example.com'], body: 'Ask cy@example.com.' }))).toMatchObject({ channel: 'email', readers: [{ address: 'bob@example.com' }] });
  expect(goesOut('sharepoint', act('publish_news', { title: 'Counters' }))).toEqual({ kind: 'page' });
  expect(goesOut('teams-send', act('delete_chat_message', { chat_id: '48:notes' }))).toBeUndefined();
});

test('a voice sent back with a heading it does not have is refused, not lost', () => {
  expect(() => suggestedBy(VOICE, '## [poems] Poems\nRhyme.', 'why')).toThrow('has no part poems');
  expect(() => suggestedBy(VOICE, 'Just words.', 'why')).toThrow('keep the headings');
});
