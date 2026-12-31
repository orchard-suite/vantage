/** A conversation that runs on a host (ORC-0077): its person's own machine, or the shared host, through the hub's routes with the reference host at the line's end. */
import { writePrefs } from '../prefs/repo.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { AggregationTemporality, InMemoryMetricExporter, MeterProvider, PeriodicExportingMetricReader, type HistogramMetricData } from '@opentelemetry/sdk-metrics';
import { ASKS, carry, hubLine, QUESTION_ASKED, ReferenceHost } from '@vantage/host';
import { fitTo, type Command } from '@vantage/host/contract';
import { SPROUT_API, SPROUT_HOSTS_API, type ConversationSummary, type SproutHost } from './contract.ts';
import { ANA, BEN, CODER, HELD, hostBench, ITEM, JOB, MACHINE, SHARED, UNHOSTED } from './hosted-bench.ts';
import { sendFires } from '../jobs/runner.ts';
import { sharedLineLive } from '../jobs/conversation.ts';
import { RUN_RESUMED, RUN_STARTED } from './about.ts';
import { tellAway } from './hosted-away.ts';
import { ASK_IN_WORDS, CHAT_HEARD } from './instructions.ts';
import { until } from './testing.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
const hub = async (o: Parameters<typeof hostBench>[0] = {}): Promise<Awaited<ReturnType<typeof hostBench>>> => (bench = await hostBench(o));
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

const hostsOf = (body: Record<string, unknown>): SproutHost[] => body['hosts'] as SproutHost[];

describe('a conversation on a machine of its person', () => {
  test('a chat started on a named machine runs there, and the hub keeps every word of it, and times its start', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    const h = await hub({ meter: new MeterProvider({ readers: [reader] }).getMeter('test') });
    expect(hostsOf((await h.call(ANA, SPROUT_HOSTS_API)).body)).toEqual([{ machine: MACHINE, can: [], here: false }]);
    const line = h.connect(ANA);
    expect(await until(async () => hostsOf((await h.call(ANA, SPROUT_HOSTS_API)).body), (hosts) => hosts[0]?.here === true && hosts[0].agent !== undefined)).toEqual([{ machine: MACHINE, agent: 'scripted', can: [], here: true }]);

    const c = await h.open(ANA);
    expect(c).toMatchObject({ host: MACHINE, title: '', state: 'done' });
    expect((await h.say(ANA, c.id, ASKS.reply('PLUM'))).status).toBe(202);
    const first = await h.when(c.id, (e) => h.ended(e).length === 1);
    expect(h.kinds(first)).toEqual(['queued', 'opening', 'opening', 'sent', 'titled', 'state', 'turn.started', 'text', 'turn.ended', 'state']);
    // While it opens on the machine, it says so, not that its agent works; once open, the agent's work shows.
    expect(first.filter((e) => e.kind === 'opening')).toMatchObject([{ on: MACHINE }, { on: null }]);
    expect(h.said(first)).toEqual(['PLUM']);
    expect(h.ended(first)[0]).toMatchObject({ outcome: 'done', model: 'scripted' });
    // The second message goes to the same session, which knows what was said.
    await h.say(ANA, c.id, ASKS.recall);
    const second = await h.when(c.id, (e) => h.ended(e).length === 2);
    expect(h.said(second)).toEqual(['PLUM', 'PLUM']);
    expect(line.down.map((d) => d.do)).toEqual(['start', 'send', 'send']);
    // The start is timed once, from the ask, to a ready host and to the agent's first word, by kind of host and template (the estate's alert reads these).
    await reader.forceFlush();
    const started = (name: string) => (exporter.getMetrics().flatMap((r) => r.scopeMetrics.flatMap((m) => m.metrics)).find((m) => m.descriptor.name === name) as HistogramMetricData | undefined)?.dataPoints.map((p) => ({ host: p.attributes['host'], template: p.attributes['template'], count: p.value.count })) ?? [];
    expect(started('vantage.sprout.host.ready')).toEqual([{ host: 'machine', template: 'scripted', count: 1 }]);
    expect(started('vantage.sprout.host.first_word')).toEqual([{ host: 'machine', template: 'scripted', count: 1 }]);

    expect(line.down[0]).toMatchObject({ do: 'start', person: 'ana@example.com', conversation: c.id });

    const kept = (await h.call(ANA, `${SPROUT_API}/${c.id}`)).body as unknown as ConversationSummary;
    // The hub keeps where it runs and the agent it runs in, with its words and its person.
    expect(kept).toMatchObject({ host: MACHINE, template: 'scripted', state: 'done' });
    expect(kept.title).not.toBe('');
    // On the machine it has the same title.
    expect(line.down[0]).toMatchObject({ name: kept.title });
    // Nothing is left on its way to the machine: each command went when the host answered it.
    expect(await h.t.ctx.db.query('select id from sprout_host_commands')).toEqual([]);
  });

  test("an item sent to a machine opens there under the item's key and title, its agent reads the item before the person's words, and each message names the page it was sent from", async () => {
    const h = await hub();
    // A host that cannot relay a question has its agent told to ask in words, or its question waits where the person never looks.
    const line = h.connect(ANA, { cannot: ['answer'] });
    const c = await h.open(ANA, MACHINE, { about: { item: ITEM.key } });
    expect(c).toMatchObject({ host: MACHINE, title: `${ITEM.key}: ${ITEM.title}` });
    await h.say(ANA, c.id, 'Start on it.');
    await h.when(c.id, (e) => h.ended(e).length === 1);
    // The page goes to a person's own machine too, with its acts, each taken by the hub's door.
    const page = { href: '/w/x/work/X-1', title: 'X-1 Berths', things: [{ kind: 'item', title: 'Berths', address: 'X-1' }], acts: [{ act: 'go', says: 'scroll to a heading', targets: ['Why'] }] };
    await h.say(ANA, c.id, ASKS.reply('PEAR'), { page });
    expect(h.said(await h.when(c.id, (e) => h.ended(e).length === 2))[1]).toBe('PEAR');
    const [start, first, second] = line.down;
    expect(start).toMatchObject({ do: 'start', name: `${ITEM.key}: ${ITEM.title}` });
    // The item goes to the agent once, with the first words; the next message is the person's alone. How the chat shows its words goes once too: nothing else on the machine says it.
    expect(first?.do === 'send' && first.words.startsWith(`${ASK_IN_WORDS}\n${CHAT_HEARD}\n\n[Opened from ${ITEM.key}: ${ITEM.title}]`) && first.words.endsWith('Start on it.')).toBe(true);
    expect(second).toMatchObject({ do: 'send', words: `[On the page "X-1 Berths" (/w/x/work/X-1)]\n[On it: item "Berths" (X-1)]\n[Acts on this page, each taken with vantage_tool {"tool":"vantage_show_on_page","arguments":{"act":"...","target":"..."}}, which moves only what your person sees, so a form it fills in is theirs to send: go: scroll to a heading ["Why"]]\n${ASK_IN_WORDS}\n\n${ASKS.reply('PEAR')}` });
  });

  test("the listener's carrier holds the machine's line over the hub's API, and a runner that ends is started again", async () => {
    const h = await hub();
    expect((await h.call(ANA, '/api/v1/hosts')).body).toMatchObject({ person: 'ana@example.com', hosts: [{ machine: MACHINE, here: false }] });
    const host = new ReferenceHost({ person: 'ana@example.com' });
    const line = hubLine({ url: 'http://hub.test', token: 'unused', machine: MACHINE, fetch: h.fetchAs(ANA) });
    const stop = new AbortController();
    let closeHost = async (): Promise<void> => undefined;
    const start = () => {
      const w = host.open();
      closeHost = () => w.close();
      return w;
    };
    const first = carry({ start, line, signal: stop.signal, retryMs: 20 });
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    expect(h.said(await h.when(c.id, (e) => h.ended(e).length === 1))).toEqual(['PLUM']);
    // The runner's process ends, and the listener starts another: the conversation goes on in the session it kept.
    await closeHost();
    expect(await first).toBe('ended');
    const second = carry({ start, line, signal: stop.signal, retryMs: 20 });
    await h.say(ANA, c.id, ASKS.recall);
    expect(h.said(await h.when(c.id, (e) => h.ended(e).length === 2))).toEqual(['PLUM', 'PLUM']);
    stop.abort();
    expect(await second).toBe('ended');
    // Hosts turned off: the hub refuses the line, and the carrier says so.
    await h.allow(false);
    expect(await carry({ start, line, signal: new AbortController().signal, retryMs: 20 })).toBe('refused');
  });

  test('a message sent while a turn runs reaches the agent in that turn, and on a host that cannot steer it waits; stop ends the turn on the machine', async () => {
    const h = await hub();
    const line = h.connect(ANA, { endless: true });
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.long);
    await h.when(c.id, (e) => e.some((x) => x.kind === 'text'));
    await h.say(ANA, c.id, ASKS.reply('KIWI'));
    // The words go into the turn under way, as an instruction, and the turn answers them.
    const e = await h.when(c.id, (x) => h.ended(x).length === 1);
    expect(line.down.map((d) => d.do)).toEqual(['start', 'send', 'steer']);
    expect(h.ended(e).map((x) => x.outcome)).toEqual(['done']);
    expect(h.said(e)[0]).toEndWith('KIWI');
    expect(e.filter((x) => x.kind === 'sent').map((x) => x.text)).toEqual([ASKS.long, ASKS.reply('KIWI')]);

    // A host that has no way to steer holds one turn at a time: the message waits for it to end.
    await line.close();
    const old = h.connect(ANA, { cannot: ['steer'], endless: true });
    const d = await h.open(ANA);
    await h.say(ANA, d.id, ASKS.long);
    await h.when(d.id, (x) => x.some((y) => y.kind === 'text'));
    await h.say(ANA, d.id, ASKS.reply('LIME'));
    await old.cross();
    expect(old.down.map((x) => x.do)).toEqual(['start', 'send']);
    expect((await h.call(ANA, `${SPROUT_API}/${d.id}/send`, 'POST', { type: 'stop' })).status).toBe(202);
    const f = await h.when(d.id, (x) => h.ended(x).length === 2);
    expect(h.ended(f).map((x) => x.outcome)).toEqual(['stopped', 'done']);
    expect(h.said(f)[1]).toBe('LIME');
    expect(old.down.map((x) => x.do)).toEqual(['start', 'send', 'interrupt', 'send']);
  });

  test("the agent's question shows as a card, and the person's answer goes back to the host, whose turn goes on with it", async () => {
    const h = await hub();
    const line = h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.question('FIG', 'LIME'));
    const asked = await h.when(c.id, (e) => e.some((x) => x.kind === 'ask'));
    const ask = asked.find((x) => x.kind === 'ask');
    expect(ask).toMatchObject({ kind: 'ask', body: { kind: 'question', questions: [{ question: QUESTION_ASKED, options: [{ label: 'FIG' }, { label: 'LIME' }] }] } });
    expect(asked.at(-1)).toMatchObject({ kind: 'state', state: 'waiting' });
    if (ask?.kind !== 'ask') return;
    // An answer to anything else is refused.
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'answer', ask: 'nothing_waits', answer: { answers: { [QUESTION_ASKED]: 'FIG' } } })).status).toBe(409);
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'answer', ask: ask.ask, answer: { answers: { [QUESTION_ASKED]: 'LIME' } } })).status).toBe(202);
    const e = await h.when(c.id, (x) => h.ended(x).length === 1);
    expect(h.said(e)).toEqual(['LIME']);
    expect(e.filter((x) => x.kind === 'ask.answered')).toMatchObject([{ ask: ask.ask, answer: { answers: { [QUESTION_ASKED]: 'LIME' } } }]);
    expect(line.down.map((d) => d.do)).toEqual(['start', 'send', 'answer']);
    expect(line.down[2]).toMatchObject({ call: ask.ask, answer: { answers: { [QUESTION_ASKED]: 'LIME' } } });
    expect(h.ended(e)[0]).toMatchObject({ outcome: 'done' });
  });

  test('work the agent left running wakes it, and the turn it begins itself lands in the conversation', async () => {
    const h = await hub();
    h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.later('FIG'));
    const e = await h.when(c.id, (x) => h.ended(x).length === 2);
    expect(h.said(e)).toEqual(['STARTED', 'FIG']);
    const own = h.ended(e)[1]!;
    expect(own.turn.startsWith('own_')).toBe(true);
    // The conversation says it works while its agent does, and rests after.
    const states = e.flatMap((x) => (x.kind === 'state' ? [x.state] : []));
    expect(states).toEqual(['working', 'done', 'working', 'done']);
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`)).body).toMatchObject({ state: 'done' });
  });

  test('a runner that starts again loses the turn under way, and the next message goes on in the session it kept', async () => {
    const h = await hub();
    const line = h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    await h.say(ANA, c.id, ASKS.long);
    await h.when(c.id, (e) => e.filter((x) => x.kind === 'turn.started').length === 2);
    await line.restart();
    const lost = await h.when(c.id, (e) => h.ended(e).length === 2);
    expect(h.ended(lost)[1]).toMatchObject({ outcome: 'failed', error: `The runner on ${MACHINE} started again before this turn ended.` });
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`)).body).toMatchObject({ state: 'failed' });

    await h.say(ANA, c.id, ASKS.recall);
    const e = await h.when(c.id, (x) => h.ended(x).length === 3);
    expect(h.said(e)[2]).toBe('PLUM');
    const resume = line.down.find((d) => d.do === 'resume');
    expect(resume).toMatchObject({ do: 'resume', conversation: c.id, person: 'ana@example.com' });
  });

  test('a line that drops loses nothing: the hub sends again what the host never answered, and takes what it missed', async () => {
    const h = await hub();
    const line = h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    await line.drop();
    await h.say(ANA, c.id, ASKS.reply('KIWI'));
    await line.cross();
    expect(h.ended(await h.events(c.id)).length).toBe(1);
    line.mend();
    const e = await h.when(c.id, (x) => h.ended(x).length === 2);
    expect(h.said(e)).toEqual(['PLUM', 'KIWI']);
    expect(e.filter((x) => x.kind === 'turn.started').length).toBe(2);
    expect(line.down.filter((d) => d.do === 'start').length).toBe(1);
  });

  test('a conversation its person deletes is stopped on the machine', async () => {
    const h = await hub();
    const line = h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`, 'DELETE')).status).toBe(200);
    // The stop reaches the machine, and the host's answer takes it off the hub's list.
    expect(await until(() => h.waiting(ANA), (rows) => rows.length === 0 && line.down.at(-1)?.do === 'stop')).toEqual([]);
    expect(line.down.at(-1)).toMatchObject({ do: 'stop', conversation: c.id });
  });

  test("takes words, answers, a card's press, and a stop, and tells its person, in plain words, what its machine did not name it can do", async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const send = (body: Record<string, unknown>) => h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', body);
    expect((await send({ type: 'answer', ask: 'ask_1', answer: { allow: true } })).status).toBe(409);
    const told = (what: string) => ({ error: `This chat runs on ${MACHINE}, which cannot ${what} yet.` });
    expect((await send({ type: 'model', model: 'harbor-large' })).body).toMatchObject(told('change its model'));
    expect((await send({ type: 'rewind', message: 'msg_1' })).body).toMatchObject(told('go back to an earlier message, or go on with a turn cut short'));
    // A press on a card reaches the card: the shared host holds its acts for Send (GRF-2014).
    expect((await send({ type: 'act', act: 'act_1', send: false })).body).toMatchObject({ error: 'that act no longer waits' });
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}/fork`, 'POST', { turn: 'trn_1' })).body).toMatchObject(told('open a side chat'));
    // A conversation of today, or one opened from a card, is the hub's own.
    expect((await h.call(ANA, SPROUT_API, 'POST', { host: MACHINE, today: true })).status).toBe(400);
    // An email a door points at goes with the words, as the line the agent reads it by (VAN-5076): Outlook's Send to Chief of Staff, into a chief of staff that runs on a host.
    const line = h.connect(ANA);
    expect((await send({ type: 'send', text: '', points: { mail: '<plum@example.com>', subject: 'Plums' } })).status).toBe(202);
    expect(await until(async () => line.down.find((d) => d.do === 'send'), Boolean)).toMatchObject({ words: expect.stringContaining("internetMessageId eq '<plum@example.com>'") });
  });
});

describe('a host of another release (ORC-0077, "How the contract grows")', () => {
  test('runs a chat with this hub: its number and the names it says that this hub does not know are passed over, and so is a kind of event; a frame with bytes on it is none', async () => {
    const h = await hub();
    const line = h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PEAR'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    const post = (lines: readonly unknown[]) => h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: lines.map((l) => JSON.stringify(l)) });
    const n = async (): Promise<number> => Number((await h.t.ctx.db.query<{ n: number }>('select n from sprout_hosted where conversation_id = $1', [c.id]))[0]?.n);
    const at = await n();
    // A newer host's event of a kind this hub does not know keeps its place, so the next one is no gap.
    expect((await post([{ conversation: c.id, n: at + 1, event: { kind: 'weather', sky: 'clear' } }])).status).toBe(200);
    expect(await n()).toBe(at + 1);
    // A picture crosses by its path at the hub, never its bytes: of a frame that carries them the hub keeps its place and nothing else.
    const picture = { name: 'shot.png', type: 'image/png', size: 3, path: `/api/sprout/conversations/${c.id}/attachments/att_1` };
    await post([{ conversation: c.id, n: at + 2, event: { kind: 'tool.ended', call: 'call_1', output: '', error: false, pictures: [{ ...picture, data: 'AAAA' }] } }]);
    expect([await n(), JSON.stringify(await h.events(c.id)).includes('call_1')]).toEqual([at + 2, false]);
    await post([{ conversation: c.id, n: at + 3, event: { kind: 'tool.ended', call: 'call_1', output: '', error: false, pictures: [picture] } }]);
    expect(await n()).toBe(at + 3);
    // A hello of another number, with names this hub does not know, is taken: the hub reads what it knows of them, and keeps the rest for a newer one.
    await line.close();
    const hello = { hello: 2, agent: 'newer', person: 'ana@example.com', can: ['model', 'persona', 'files', 'dreams'], cannot: ['steer', 'fly'] };
    expect((await post([hello])).status).toBe(200);
    expect(hostsOf((await h.call(ANA, SPROUT_HOSTS_API)).body)).toEqual([{ machine: MACHINE, agent: 'newer', can: ['files', 'model', 'persona'], here: true }]);
    expect(await h.t.ctx.db.query('select can, cannot from sprout_hosts')).toEqual([{ can: hello.can, cannot: hello.cannot }]);
    // The hub sends a host only what it named: files go to a host that named them, and to no other.
    const send: Omit<Extract<Command, { do: 'send' }>, 'id'> = { do: 'send', conversation: c.id, turn: 'trn_1', message: 'msg_1', words: 'Hi', files: [picture] };
    expect(fitTo(send, [])).toEqual({ do: 'send', conversation: c.id, turn: 'trn_1', message: 'msg_1', words: 'Hi' });
    expect(fitTo(send, ['files'])).toEqual(send);
  });
});

describe('whose machine it is', () => {
  test("a machine runs only its own person's conversations", async () => {
    const h = await hub();
    h.connect(ANA);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    const before = await h.when(c.id, (e) => h.ended(e).length === 1);

    // Ben may not start a conversation on a machine Ana named, nor say a word in hers.
    expect((await h.call(BEN, SPROUT_API, 'POST', { host: MACHINE })).status).toBe(404);
    expect((await h.say(BEN, c.id, 'hello')).status).toBe(404);
    // A machine of the same name that Ben names is his own: its line carries none of Ana's commands.
    expect((await h.name(BEN)).status).toBe(200);
    const frames = (as: typeof ANA, lines: string[]) => h.call(as, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines });
    // A runner signed in as Ben that says it runs for Ana is refused.
    expect((await frames(BEN, [JSON.stringify({ hello: 1, agent: 'scripted', person: 'ana@example.com' })])).status).toBe(403);
    // Nothing Ben's machine says changes Ana's conversation.
    expect((await frames(BEN, [JSON.stringify({ conversation: c.id, n: 5, event: { kind: 'text', turn: 'trn_x', block: 0, delta: 'not hers' } })])).status).toBe(200);
    expect(await h.events(c.id)).toEqual(before);
    expect(await h.waiting(BEN)).toEqual([]);
    expect(hostsOf((await h.call(BEN, SPROUT_HOSTS_API)).body).map((x) => x.machine)).toEqual([MACHINE]);

    // A run of Ana's item: Ben may not join it until he is an admin of its space. Then he reads it and steers it in words, signed, and the rest of it stays hers.
    const run = (await h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: MACHINE })).body['conversation'] as ConversationSummary;
    await h.when(run.id, (e) => h.ended(e).length === 1);
    // Its turn ended, and it is still the item's run: a second press wakes it where it rests with the hub's own message, and never starts another beside it.
    expect((await h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: MACHINE })).body).toMatchObject({ started: false, resumed: true, conversation: { id: run.id } });
    const woken = await h.when(run.id, (e) => h.ended(e).length === 2);
    expect(woken.flatMap((x) => (x.kind === 'queued' ? [x.text] : []))).toEqual([RUN_STARTED, expect.stringContaining(RUN_RESUMED)]);
    expect((await h.call(BEN, `${SPROUT_API}/${run.id}`)).status).toBe(404);
    expect((await h.say(BEN, run.id, 'Ship it.')).status).toBe(404);
    const ben = (await h.call(BEN, '/api/v1/me')).body['userId'] as string;
    expect((await h.call(ANA, `/api/v1/admin/users/${ben}`, 'PATCH', { system: 'platform' })).status).toBe(200);
    // A sign-in made after the grant, as his next one is.
    const admin = { ...BEN, 'x-forwarded-preferred-username': 'ben@example.com' };
    expect((await h.call(admin, `${SPROUT_API}/${run.id}`)).status).toBe(200);
    expect((await h.say(admin, run.id, 'Ship it.')).status).toBe(202);
    const joined = await h.when(run.id, (e) => h.ended(e).length === 3);
    expect(joined.filter((x) => x.kind === 'queued').at(-1)).toMatchObject({ text: '[ben@example.com, an admin of this space, writes:] Ship it.' });
    expect((await h.say(admin, run.id, 'Begin again.', { fresh: true })).status).toBe(403);
    // A chat of Ana's that runs no item stays hers alone, admin or not.
    expect((await h.say(admin, c.id, 'hello')).status).toBe(404);
  });

  test("a start the host refuses as another person's shows on the conversation, and runs nothing", async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    // The host on Ana's machine answers by hand: it runs for someone else.
    const down = await until(() => h.waiting(ANA), (rows) => rows.length > 0);
    expect(down.map((d) => [d.command.do, d.command.person])).toEqual([['start', 'ana@example.com']]);
    const refusal = { re: `hc_${down[0]!.id}`, ok: false, why: 'not-yours', says: 'This host runs only for ben@example.com.' };
    expect((await h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [JSON.stringify(refusal)] })).status).toBe(200);
    const e = await h.events(c.id);
    expect(h.ended(e)[0]).toMatchObject({ outcome: 'failed', error: 'This host runs only for ben@example.com.' });
    expect(await h.t.ctx.db.query('select id from sprout_host_commands')).toEqual([]);
    // The answer comes a second time, as after a line that dropped: it changes nothing.
    await h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [JSON.stringify(refusal)] });
    expect(await h.events(c.id)).toEqual(e);
  });

  test('an admin turns hosts on and off for the whole hub', async () => {
    const h = await hub({ bare: true });
    // Off until an admin says otherwise: no machine is named.
    expect((await h.name(ANA)).status).toBe(403);
    expect(hostsOf((await h.call(ANA, SPROUT_HOSTS_API)).body)).toEqual([]);
    // Only an admin changes it.
    expect(await h.allow(true, BEN)).not.toBe('saved');
    expect((await h.name(BEN)).status).toBe(403);
    expect(await h.allow(true)).toBe('saved');
    expect((await h.name(BEN)).status).toBe(200);
    h.connect(BEN);
    const c = await h.open(BEN);
    await h.say(BEN, c.id, ASKS.reply('PLUM'));
    await h.when(c.id, (e) => h.ended(e).length === 1);

    // Off again: the machine's line is refused both ways, no message goes to it, and none is listed.
    expect(await h.allow(false)).toBe('saved');
    expect((await h.say(BEN, c.id, ASKS.reply('KIWI'))).status).toBe(403);
    expect((await h.call(BEN, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [] })).status).toBe(403);
    expect((await h.call(BEN, `/api/v1/hosts/${MACHINE}/frames`)).status).toBe(403);
    expect((await h.call(BEN, SPROUT_API, 'POST', { host: MACHINE })).status).toBe(403);
    expect(hostsOf((await h.call(BEN, SPROUT_HOSTS_API)).body)).toEqual([]);
    // What was said stays readable.
    expect(h.said(await h.events(c.id))).toEqual(['PLUM']);
  });

  test('a person takes their machine away, and nothing more goes to it', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    expect((await h.call(ANA, `/api/v1/hosts/${MACHINE}`, 'DELETE')).body).toEqual({ removed: true });
    expect((await h.say(ANA, c.id, 'hello')).status).toBe(404);
    expect((await h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [] })).status).toBe(404);
  });
});

describe('a machine that sleeps', () => {
  const waits = (e: Awaited<ReturnType<Awaited<ReturnType<typeof hostBench>>['events']>>) => e.flatMap((x) => (x.kind === 'host' ? [x.waits] : []));

  test('the conversation says it waits on the machine, once, and goes on when the machine is back', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    const asleep = await h.when(c.id, (e) => e.some((x) => x.kind === 'host'));
    expect(asleep.at(-1)).toMatchObject({ kind: 'host', machine: MACHINE, waits: true });
    // A second message, and the hub's look at quiet machines, say it no second time.
    await h.say(ANA, c.id, ASKS.reply('KIWI'));
    expect(await tellAway(h.t.ctx)).toBe(0);
    expect(waits(await h.events(c.id))).toEqual([true]);
    expect(h.ended(await h.events(c.id))).toEqual([]);

    h.connect(ANA);
    const e = await h.when(c.id, (x) => h.ended(x).length === 2);
    expect(waits(e)).toEqual([true, false]);
    expect(h.said(e)).toEqual(['PLUM', 'KIWI']);
  });

  test('a machine that goes quiet in the middle of a turn is said to be waited on', async () => {
    const h = await hub();
    const line = h.connect(ANA, { endless: true });
    // The machine is here before it is asked, so nothing waits on it yet.
    await until(async () => hostsOf((await h.call(ANA, SPROUT_HOSTS_API)).body), (x) => x[0]?.agent !== undefined);
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.long);
    await h.when(c.id, (e) => e.some((x) => x.kind === 'text'));
    await line.drop();
    // The message may have beaten the machine's first word, which said a wait and its end already.
    const before = waits(await h.events(c.id)).length;
    const since = (e: Parameters<typeof waits>[0]): boolean[] => waits(e).slice(before);
    // A conversation with nothing under way waits on no machine.
    const idle = await h.open(ANA);
    await h.t.ctx.db.query("update sprout_hosts set seen_at = now() - interval '2 minutes'");
    expect(await tellAway(h.t.ctx)).toBe(1);
    expect(since(await h.events(c.id))).toEqual([true]);
    expect(waits(await h.events(idle.id))).toEqual([]);
    line.mend();
    expect(since(await h.when(c.id, (x) => since(x).length === 2))).toEqual([true, false]);
    // The turn went on while the line was down, and takes a stop now it is back.
    await h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'stop' });
    const e = await h.when(c.id, (x) => h.ended(x).length === 1);
    expect(h.ended(e)[0]).toMatchObject({ outcome: 'stopped' });
  });
});

describe('the shared host', () => {
  test("a chat and a run on an item start through one path onto the shared host, only on a template their person holds, which only the runtime holds, and each turn spends its person's allowance", async () => {
    const h = await hub({ shared: true });
    // Only the hub's own runtime holds the shared host's line: a person's own sign-in is refused.
    expect((await h.call(ANA, '/api/v1/shared-host/frames', 'POST', { lines: [] })).status).toBe(403);
    // No one may name a machine as the shared host.
    expect((await h.name(ANA, 'sandbox')).status).toBe(409);
    const line = h.connect(SHARED, { can: ['model', 'effort', 'persona'] });
    // The picks the shared host named are those a new chat there shows.
    expect(await until(async () => (await h.call(BEN, SPROUT_HOSTS_API)).body['shared'], (s) => s !== undefined && (s as { can: string[] }).can.length > 0)).toEqual({ can: ['model', 'effort', 'persona'] });
    // The shared host runs Claude Code with a shell and files, so only a template its person holds goes there (ORC-0077 point 13).
    // With no default template a chat that names none, or asks for the sandbox bare, has nowhere to run; one nobody gave them is refused.
    expect((await h.call(BEN, SPROUT_API, 'POST', {})).status).toBe(409);
    expect((await h.call(BEN, SPROUT_API, 'POST', { host: 'sandbox' })).status).toBe(409);
    expect((await h.call(BEN, SPROUT_API, 'POST', { template: HELD })).status).toBe(403);
    expect((await h.call(BEN, SPROUT_HOSTS_API)).body['templates']).toEqual([{ name: CODER, title: CODER }]);
    const chat = (await h.call(BEN, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
    const run = (await h.call(ANA, SPROUT_API, 'POST', { about: { item: ITEM.key }, host: 'sandbox', template: CODER })).body as unknown as ConversationSummary;
    expect([chat, run]).toMatchObject([{ host: 'sandbox', template: CODER }, { host: 'sandbox', template: CODER, title: `${ITEM.key}: ${ITEM.title}` }]);
    // The runtime reads back which copy runs, and stops the moment its person may use the agent no more (ORC-2008).
    expect((await h.call(h.runtime!, `/api/v1/sprout/shared/${chat.id}`)).body['template']).toEqual({ name: CODER, version: 1, mark: 'copy-1' });
    await h.call(ANA, `/api/v1/templates/${CODER}/access`, 'PUT', { remove: ['everyone'] });
    expect((await h.call(h.runtime!, `/api/v1/sprout/shared/${chat.id}`)).body['template']).toMatchObject({ why: expect.stringContaining('not an agent its person may use') });
    await h.call(ANA, `/api/v1/templates/${CODER}/access`, 'PUT', { add: ['everyone'] });
    // With a default template, a chat that names none runs on the shared host too, on that template (ORC-0080).
    const text = (await h.call(ANA, '/api/v1/text/read?address=sprout')).body['text'] as string;
    await h.call(ANA, '/api/v1/text/write', 'POST', { writes: [{ address: 'sprout', text: text.replace('shared: true', `shared: true\n  template: ${CODER}`) }] });
    expect((await h.call(BEN, SPROUT_API, 'POST', {})).body).toMatchObject({ host: 'sandbox', template: CODER });
    expect((await h.call(BEN, SPROUT_HOSTS_API)).body).toMatchObject({ default: { host: 'sandbox', template: CODER }, templates: [{ name: CODER, sprout: true }] });
    // A chat there starts on the model, level, and persona its person picked, which the runtime reads back, and keeps them once its first message went.
    const picked = (await h.call(BEN, SPROUT_API, 'POST', { model: 'quay-fast', effort: 'high', persona: 'default' })).body as unknown as ConversationSummary;
    expect(picked).toMatchObject({ host: 'sandbox', model: 'quay-fast', effort: 'high', persona: 'default' });
    expect((await h.call(h.runtime!, `/api/v1/sprout/shared/${picked.id}`)).body).toMatchObject({ model: 'quay-fast', effort: 'high' });
    expect((await h.call(BEN, `${SPROUT_API}/${picked.id}/send`, 'POST', { type: 'effort', effort: 'low' })).status).toBe(200);
    expect((await h.say(BEN, picked.id, ASKS.reply('FIG'))).status).toBe(202);
    expect((await h.call(BEN, `${SPROUT_API}/${picked.id}/send`, 'POST', { type: 'model', model: 'harbor-large' })).status).toBe(409);
    expect((await h.call(BEN, SPROUT_API, 'POST', { persona: 'nobody-here' })).status).toBe(400);
    await h.say(BEN, chat.id, ASKS.reply('FIG'));
    await h.say(ANA, run.id, 'Start on it.');
    expect(h.said(await h.when(chat.id, (e) => h.ended(e).length === 1))).toEqual(['FIG']);
    expect(h.ended(await h.when(run.id, (e) => h.ended(e).length === 1))[0]).toMatchObject({ outcome: 'done' });
    // One line carried both, each started for its own person.
    expect(line.down.filter((d) => d.do === 'start').map((d) => [d.conversation, 'person' in d ? d.person : ''])).toEqual(expect.arrayContaining([[chat.id, 'ben@example.com'], [run.id, 'ana@example.com']]));
    // Each turn counts against its person's allowance, as a turn the hub runs does.
    expect((await h.t.ctx.db.query<{ conversation_id: string }>('select conversation_id from sprout_turns order by conversation_id')).map((r) => r.conversation_id).sort()).toEqual([chat.id, picked.id, run.id].sort());

    // The runtime reads a person's own conversation back with the model it runs on now and its person's stack (ORC-0080).
    const [benRow] = await h.t.ctx.db.query<{ id: string }>("select id from users where email = 'ben@example.com'");
    await writePrefs(h.t.ctx.db, benRow!.id, { 'sprout.instructions': 'Call me Ben.', 'sprout.model': 'ben-model' });
    const back = (await (await h.t.app.request(`/api/v1/sprout/shared/${chat.id}`, { headers: { ...h.runtime!, origin: new URL(h.t.ctx.config.PUBLIC_URL).origin } })).json()) as { model: string; stack?: { text: string; parts: { layer: string; name: string; version: string }[] } };
    expect(back.model).toBe('ben-model');
    expect(back.stack?.parts).toEqual([{ layer: 'person', name: 'standing', version: expect.any(String) }]);
    expect(back.stack?.text).toContain('Call me Ben.');

    // A quiet conversation's files are the runtime's to keep and read back, never a person's, and they go with the conversation.
    const files = (as: Readonly<Record<string, string>>, method: 'GET' | 'PUT', body?: Uint8Array) => h.t.app.request(`/api/v1/sprout/shared/${chat.id}/files`, { method, headers: { ...as, origin: new URL(h.t.ctx.config.PUBLIC_URL).origin }, ...(body ? { body: body as BodyInit } : {}) });
    const pack = new Uint8Array([40, 181, 47, 253, 1, 2, 3]);
    expect((await files(h.runtime!, 'GET')).status).toBe(404);
    expect((await files(BEN, 'PUT', pack)).status).toBe(403);
    expect((await files(h.runtime!, 'PUT', pack)).status).toBe(200);
    expect(new Uint8Array(await (await files(h.runtime!, 'GET')).arrayBuffer())).toEqual(pack);
    expect((await files(BEN, 'GET')).status).toBe(403);
    await h.call(BEN, `${SPROUT_API}/${chat.id}`, 'DELETE');
    expect((await files(h.runtime!, 'GET')).status).toBe(404);
  });
  test("a person's conversations run on the machine they picked first while the hub reaches it, and on the shared host while it is away (ORC-0077 point 4)", async () => {
    const h = await hub({ shared: true });
    const text = (await h.call(ANA, '/api/v1/text/read?address=sprout')).body['text'] as string;
    await h.call(ANA, '/api/v1/text/write', 'POST', { writes: [{ address: 'sprout', text: text.replace('shared: true', `shared: true\n  template: ${CODER}`) }] });
    const [ana] = await h.t.ctx.db.query<{ id: string }>("select id from users where email = 'ana@example.com'");
    const seen = (here: boolean) => h.t.ctx.db.query(`update sprout_hosts set seen_at = ${here ? 'now()' : 'null'} where user_id = $1 and machine = $2`, [ana!.id, MACHINE]);
    const chat = async () => (await h.call(ANA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    const offer = async () => (await h.call(ANA, `/api/v1/items/${ITEM.key}/templates`)).body as { default?: { host: string; template?: string } };
    // Picked nowhere, the estate's template on the shared host takes them, here or not.
    await seen(true);
    expect(await chat()).toMatchObject({ host: 'sandbox', template: CODER });
    await writePrefs(h.t.ctx.db, ana!.id, { 'sprout.host': MACHINE });
    // Picked and here: a new chat and an item's Start go to the machine.
    expect((await chat()).host).toBe(MACHINE);
    expect((await offer()).default).toMatchObject({ host: MACHINE });
    // Away: both go where the hub runs them.
    await seen(false);
    expect(await chat()).toMatchObject({ host: 'sandbox', template: CODER });
    expect((await offer()).default).toMatchObject({ host: 'sandbox', template: CODER });
    // A person who asks for the shared host gets it, here or not.
    await seen(true);
    expect((await h.call(ANA, SPROUT_API, 'POST', { host: 'sandbox' })).body).toMatchObject({ host: 'sandbox', template: CODER });
  });
  test('a shared host that starts again keeps each conversation its hello holds, with its turn and its commands, and closes the rest (GRF-1005)', async () => {
    const h = await hub({ shared: true });
    const line = h.connect(SHARED, { endless: true });
    const kept = (await h.call(BEN, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
    const lost = (await h.call(ANA, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
    for (const c of [kept, lost]) {
      await h.say(c === kept ? BEN : ANA, c.id, ASKS.long);
      await h.when(c.id, (e) => e.some((x) => x.kind === 'turn.started'));
    }
    // Graft stops: its line drops while the turns go on, and a stop waits on its way.
    await line.drop();
    expect((await h.call(BEN, `${SPROUT_API}/${kept.id}/send`, 'POST', { type: 'stop' })).status).toBe(202);
    const waits = async (id: string) => (await h.t.ctx.db.query<{ id: string }>('select id from sprout_host_commands where conversation_id = $1 order by id', [id])).map((r) => r.id);
    const before = await waits(kept.id);
    expect(before.length).toBeGreaterThan(0);
    // The next Graft says hello, holding the one it picked up.
    const hello = JSON.stringify({ hello: 1, agent: 'claude-code', person: '', holds: [kept.id] });
    expect((await h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: [hello] })).status).toBe(200);
    expect(h.ended(await h.when(lost.id, (e) => h.ended(e).length === 1))[0]).toMatchObject({ outcome: 'failed', error: 'The shared host started again before this turn ended.' });
    expect(h.ended(await h.events(kept.id))).toEqual([]);
    expect((await waits(kept.id)).slice(0, before.length)).toEqual(before);
    // The line is back: the stop reaches the turn it held, which ends as stopped, not lost.
    line.mend();
    expect(h.ended(await h.when(kept.id, (e) => h.ended(e).length === 1))[0]).toMatchObject({ outcome: 'stopped' });
  });

  test('a person past their cap of open conversations on the shared host waits, is told why, and goes on when one of theirs goes quiet (ORC-0077 point 15)', async () => {
    const h = await hub({ shared: true });
    h.connect(SHARED);
    const cap = h.t.ctx.config.SPROUT_HOSTED_PER_PERSON;
    const chats: ConversationSummary[] = [];
    for (let i = 0; i <= cap; i++) chats.push((await h.call(BEN, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary);
    const open = chats.slice(0, cap);
    const last = chats.at(-1)!;
    for (const c of open) await h.say(BEN, c.id, ASKS.reply('FIG'));
    for (const c of open) await h.when(c.id, (e) => h.ended(e).length === 1);
    await h.say(BEN, last.id, ASKS.reply('KIWI'));
    const told = await h.when(last.id, (e) => e.some((x) => x.kind === 'queue.waiting'));
    expect(told.find((x) => x.kind === 'queue.waiting')).toMatchObject({ why: 'hosted' });
    expect(h.ended(told)).toEqual([]);
    // Another person's conversation is held to their own cap, not Ben's.
    const ana = (await h.call(ANA, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
    await h.say(ANA, ana.id, ASKS.reply('PEAR'));
    await h.when(ana.id, (e) => h.ended(e).length === 1);
    // One of Ben's goes quiet: its session ends, and the one that waited opens.
    const [quiet] = await h.t.ctx.db.query<{ n: number }>('select n from sprout_hosted where conversation_id = $1', [open[0]!.id]);
    const ended = JSON.stringify({ conversation: open[0]!.id, n: quiet!.n + 1, event: { kind: 'session.ended', why: 'idle' } });
    expect((await h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: [ended] })).status).toBe(200);
    expect(h.said(await h.when(last.id, (e) => h.ended(e).length === 1))).toEqual(['KIWI']);
  });
  test("a fired job runs as a conversation on the shared host on its template, for its person, with its brief first; its install pays for its turns, and its person's list leaves it out (ORC-0077 point 1)", async () => {
    const h = await hub({ shared: true });
    const line = h.connect(SHARED);
    await until(() => sharedLineLive(h.t.ctx.db, h.orgId), (live) => live);
    const ws = ((await h.call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
    const fire = async (template: string): Promise<{ install: string; run: string }> => {
      const install = (await h.call(ANA, '/api/v1/installs', 'POST', { workspace: ws.slug, template, people: ['ana@example.com'] })).body['id'] as string;
      expect((await h.call(ANA, `/api/v1/installs/${install}/switch`, 'POST', { on: true })).status).toBe(200);
      const fired = await h.call(ANA, `/api/v1/installs/${install}/run`, 'POST', {});
      expect(fired.status).toBe(202);
      return { install, run: fired.body['run'] as string };
    };
    const { install, run } = await fire(JOB);
    // A template the runtime does not host is refused for good, with why: no fire goes anywhere but the shared host.
    const elsewhere = await fire(UNHOSTED);
    expect(await sendFires(h.t.ctx, h.orgId)).toMatchObject({ sent: 1, refused: 1 });
    expect(await h.t.ctx.db.query('select id from sprout_conversation_rows where job_run = $1', [elsewhere.run])).toEqual([]);
    expect((await h.t.ctx.db.query<{ refused: string }>('select refused from job_fires where run = $1', [elsewhere.run]))[0]?.refused).toBe(`the runtime hosts no agent for the template ${UNHOSTED}`);
    const [job] = await h.t.ctx.db.query<{ id: string; user_id: string }>('select id, user_id from sprout_conversation_rows where job_run = $1', [run]);
    expect(job?.user_id).toBe(h.key(ANA).userId);
    await h.when(job!.id, (e) => h.ended(e).length === 1);
    const [start, brief] = line.down.filter((d) => d.conversation === job!.id);
    expect(start).toMatchObject({ do: 'start', person: 'ana@example.com', template: JOB });
    expect(brief?.do === 'send' && brief.words.startsWith('## The job') && /- You work for: (.+ \()?ana@example\.com\b/.test(brief.words)).toBe(true);
    // Sent again, the fire is the same run: no second conversation.
    await h.t.ctx.db.query('update job_fires set sent_at = null where run = $1', [run]);
    await sendFires(h.t.ctx, h.orgId);
    expect(await h.t.ctx.db.query('select id from sprout_conversation_rows where job_run = $1', [run])).toHaveLength(1);
    // The runtime reads the job back with it, to lend its tools the install's authority and meter its turns against the install.
    // It names each person in lower case however their sign-in stores them, or the runtime's records split one person in two.
    await h.t.ctx.db.query("update users set email = 'Ana@Example.com' where id = $1", [h.key(ANA).userId]);
    expect((await h.call(h.runtime!, `/api/v1/sprout/shared/${job!.id}`)).body).toMatchObject({ person: 'ana@example.com', open: true, job: { install, run, workspace: ws.slug, mode: 'personal', by: 'ana@example.com' } });
    // Its turn is kept under its run, for the Jobs room's meter, and spent nothing of its person's allowance; their list shows only their own conversations.
    expect(await h.t.ctx.db.query('select run from sprout_turn_rows where conversation_id = $1', [job!.id])).toEqual([{ run }]);
    expect(await h.t.ctx.db.query('select 1 from sprout_turns where conversation_id = $1', [job!.id])).toEqual([]);
    expect(((await h.call(ANA, SPROUT_API)).body['conversations'] as { id: string }[]).map((c) => c.id)).not.toContain(job!.id);
  });
});
