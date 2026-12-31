/**
 * The one suite that holds a host to the contract (ORC-0077 point 3). It
 * talks to a host over a wire as the hub would and checks what comes
 * back, case by case. Every host passes it: the runner on a person's
 * machine, the same runner in a sandbox, and an agent app's adapter. A
 * case names what the contract says in plain words, so a failure reads
 * as the rule that broke.
 */
import { HOST_CONTRACT, OWN_TURN, type Ability, type EventFrame, type Optional, type Outcome, type Reply } from './contract.ts';
import { Bench, expect, Failed } from './bench.ts';
import { ASKS } from './test-agent.ts';
import type { Wire } from './wire.ts';

export interface SuiteOptions {
  /** Starts one process of the host and answers the wire to it. The suite starts a second to show a session outlives the first. */
  readonly open: () => Wire | Promise<Wire>;
  /** The person the host runs for. */
  readonly person: string;
  /** How long a case waits for a frame, in milliseconds. A host with a real model needs minutes. */
  readonly waitMs?: number;
  /** Only the cases whose name holds these words. */
  readonly only?: string | undefined;
  /** Hears each case as it ends. */
  readonly log?: (line: string) => void;
}

export interface SuiteReport {
  readonly passed: readonly string[];
  readonly failed: readonly { readonly name: string; readonly why: string }[];
}

/** A person no host under test runs for. */
const STRANGER = 'stranger@example.invalid';

class Run {
  bench!: Bench;
  private made = 0;
  private lacks: readonly string[] = [];
  private named: readonly string[] = [];
  private readonly opened = new Set<string>();
  private readonly stamp = Date.now().toString(36);

  constructor(readonly o: SuiteOptions) {}

  get waitMs(): number {
    return this.o.waitMs ?? 10_000;
  }

  /** Starts a process of the host, in place of the one before. */
  async reopen(): Promise<void> {
    await this.bench?.close();
    this.opened.clear();
    this.bench = new Bench(await this.o.open(), this.waitMs);
    const hello = await this.bench.greeted();
    this.lacks = hello.cannot ?? [];
    this.named = hello.can ?? [];
  }

  /** Whether the host named an ability in its hello: the hub asks it only for those. */
  can(ability: Ability): boolean {
    return this.named.includes(ability);
  }

  /** Whether the host said in its hello that it has no way to do a verb. */
  cannot(verb: Optional): boolean {
    return this.lacks.includes(verb);
  }

  /** A conversation no case used before. */
  fresh(): string {
    return `cnv_suite_${this.stamp}_${++this.made}`;
  }

  async start(conversation: string): Promise<Reply & { readonly ok: true; readonly session: string }> {
    const r = await this.bench.ask({ do: 'start', conversation, person: this.o.person, name: 'Host contract suite' });
    expect(r.ok, `start was refused: ${r.ok ? '' : r.says}`);
    expect(typeof r.session === 'string' && r.session !== '', 'start answered no session');
    this.opened.add(conversation);
    return r as Reply & { readonly ok: true; readonly session: string };
  }

  async resume(conversation: string, session: string): Promise<Reply> {
    const r = await this.bench.ask({ do: 'resume', conversation, person: this.o.person, name: 'Host contract suite', session });
    if (r.ok) this.opened.add(conversation);
    return r;
  }

  /** Sends a message as a new turn; answers the turn's id once the host took it. */
  async send(conversation: string, words: string): Promise<string> {
    const turn = `trn_${this.stamp}_${++this.made}`;
    const r = await this.bench.ask({ do: 'send', conversation, turn, message: `msg_${turn}`, words });
    expect(r.ok, `send was refused: ${r.ok ? '' : `${r.why}: ${r.says}`}`);
    return turn;
  }

  async ended(conversation: string, turn: string): Promise<{ readonly outcome: Outcome; readonly said: string; readonly frame: EventFrame }> {
    const frame = await this.bench.event(conversation, 'turn.ended', (e) => e.turn === turn);
    return { outcome: frame.event.outcome, said: this.bench.said(conversation, turn), frame };
  }

  /** One whole turn: the message, and how it ended. */
  async turn(conversation: string, words: string): Promise<{ readonly turn: string; readonly outcome: Outcome; readonly said: string }> {
    const turn = await this.send(conversation, words);
    return { turn, ...(await this.ended(conversation, turn)) };
  }

  /** Ends every conversation a case left open, so a host with a real agent keeps no process past its case. */
  async tidy(): Promise<void> {
    for (const conversation of this.opened) await this.bench.ask({ do: 'stop', conversation }).catch(() => undefined);
    this.opened.clear();
  }

  closed(conversation: string): void {
    this.opened.delete(conversation);
  }
}

function refused(r: Reply, why: string, what: string): void {
  expect(!r.ok, `${what} was taken, and the contract refuses it as ${why}`);
  expect(r.why === why, `${what} was refused as ${r.why}, and the contract says ${why}`);
}

type Case = readonly [name: string, run: (t: Run) => Promise<void>];

export const CASES: readonly Case[] = [
  [
    'a host says hello first, with the contract it speaks and the person it runs for',
    async (t) => {
      const hello = await t.bench.greeted();
      expect(hello.hello === HOST_CONTRACT, `the host speaks contract ${hello.hello}, and this suite holds contract ${HOST_CONTRACT}`);
      expect(hello.person === t.o.person, `the host says it runs for ${hello.person}, and it was started for ${t.o.person}`);
    },
  ],
  [
    'start opens a session, and a sent message is answered in a turn',
    async (t) => {
      const c = t.fresh();
      const started = await t.start(c);
      expect(started.at === 0, `a new conversation starts at event 0, and start answered ${started.at}`);
      const { turn, outcome, said } = await t.turn(c, ASKS.reply('PONG'));
      expect(outcome === 'done', `the turn ended ${outcome}`);
      expect(said.includes('PONG'), `the turn said "${said}", and it was asked for PONG`);
      const heard = t.bench.heard(c);
      const began = heard.find((f) => f.event.kind === 'turn.started' && f.event.turn === turn);
      expect(began !== undefined && began.event.kind === 'turn.started' && began.event.message === `msg_${turn}`, 'no turn.started named the turn and its message');
      const first = heard.find((f) => f.event.kind === 'text');
      expect(first !== undefined && began.n < first.n, 'the turn spoke before it started');
      // The hub heads a message for the shared host with the day and the page its person is on; the ask is the words after.
      const headed = await t.turn(c, `[Wednesday, December 23, 2026, 9:00 AM CST (America/Chicago)]\n[On the page: Shop work]\n\n${ASKS.reply('HEADED')}`);
      expect(headed.said.includes('HEADED'), `a message headed with the day and the page was answered "${headed.said}", and it asked for HEADED`);
    },
  ],
  [
    'events count from 1 by one, in order',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      await t.turn(c, ASKS.reply('COUNT'));
      const places = t.bench.heard(c).map((f) => f.n);
      expect(
        places.every((n, i) => n === i + 1),
        `the events were numbered ${places.join(', ')}`,
      );
    },
  ],
  [
    'start on an open conversation answers the session it has',
    async (t) => {
      const c = t.fresh();
      const first = await t.start(c);
      await t.turn(c, ASKS.reply('ONCE'));
      const again = await t.start(c);
      expect(again.session === first.session, 'a second start opened another session');
      expect(again.at === t.bench.heard(c).length, `the second start answered place ${again.at}, and ${t.bench.heard(c).length} events were sent`);
    },
  ],
  [
    'send is refused while a turn runs, interrupt stops the turn, and the session goes on',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const long = await t.send(c, ASKS.long);
      await t.bench.event(c, 'text', (e) => e.turn === long);
      refused(await t.bench.ask({ do: 'send', conversation: c, turn: 'trn_second', message: 'msg_second', words: ASKS.reply('LATE') }), 'busy', 'a send while a turn ran');
      const stopped = await t.bench.ask({ do: 'interrupt', conversation: c });
      if (t.cannot('interrupt')) refused(stopped, 'cannot', 'an interrupt on a host that said it cannot');
      else expect(stopped.ok, 'interrupt was refused, and the host never said it cannot');
      const end = await t.ended(c, long);
      const wanted = t.cannot('interrupt') ? 'done' : 'stopped';
      expect(end.outcome === wanted, `the turn ended ${end.outcome}, and ${wanted} was expected`);
      const after = await t.turn(c, ASKS.reply('AFTER'));
      expect(after.outcome === 'done' && after.said.includes('AFTER'), `the turn after ended ${after.outcome} and said "${after.said}"`);
    },
  ],
  [
    'a steer reaches the turn under way as an instruction, and one with no turn running is refused',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const long = await t.send(c, ASKS.long);
      await t.bench.event(c, 'text', (e) => e.turn === long);
      const steer = { do: 'steer' as const, conversation: c, turn: long, message: `msg_steer_${long}`, words: ASKS.reply('PEAR') };
      const r = await t.bench.ask(steer);
      if (t.cannot('steer')) {
        refused(r, 'cannot', 'a steer on a host that said it cannot');
        await t.bench.ask({ do: 'interrupt', conversation: c });
        await t.ended(c, long);
        return;
      }
      expect(r.ok, `the steer was refused: ${r.ok ? '' : `${r.why}: ${r.says}`}`);
      const read = await t.bench.event(c, 'steered', (e) => e.message === steer.message);
      expect(read.event.taken, 'the agent let the steer go unread while its turn ran');
      const end = await t.ended(c, long);
      expect(end.outcome === 'done' && end.said.includes('PEAR'), `the steered turn ended ${end.outcome} and said "${end.said.slice(-200)}"`);
      const began = t.bench.heard(c).filter((f) => f.event.kind === 'turn.started').length;
      expect(began === 1, `the steer began ${began - 1} turns of its own, and it joins the turn under way`);
      refused(await t.bench.ask({ ...steer, message: 'msg_steer_late' }), 'no-turn', 'a steer into a turn that ended');
    },
  ],
  [
    'a question waits on the person, and the turn goes on with their answer',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const turn = await t.send(c, ASKS.question('FIG', 'LIME'));
      if (t.cannot('answer')) {
        await t.ended(c, turn);
        const asked = t.bench.heard(c).some((f) => f.event.kind === 'asked');
        expect(!asked, 'the host said it cannot answer, and it raised a question no answer can reach');
        return;
      }
      const asked = await t.bench.event(c, 'asked', (e) => e.turn === turn);
      const ask = asked.event.ask;
      expect(ask.kind === 'question' && ask.questions.length > 0, 'the question raised asks nothing');
      if (ask.kind !== 'question') return;
      const q = ask.questions[0]!;
      const pick = q.options.find((o) => o.label.toUpperCase().includes('LIME'))?.label ?? 'LIME';
      refused(await t.bench.ask({ do: 'answer', conversation: c, call: `${asked.event.call}_not`, answer: { answers: { [q.question]: pick } } }), 'no-turn', 'an answer to a call no question waits on');
      const r = await t.bench.ask({ do: 'answer', conversation: c, call: asked.event.call, answer: { answers: { [q.question]: pick } } });
      expect(r.ok, `the answer was refused: ${r.ok ? '' : `${r.why}: ${r.says}`}`);
      const end = await t.ended(c, turn);
      expect(end.outcome === 'done' && end.said.toUpperCase().includes('LIME'), `the answered turn ended ${end.outcome} and said "${end.said.slice(-200)}"`);
    },
  ],
  [
    'a host that named grow takes a send whose limits name a bigger budget',
    async (t) => {
      if (!t.can('grow')) return;
      const c = t.fresh();
      await t.start(c);
      const turn = `trn_grow_${t.fresh()}`;
      const sent = await t.bench.ask({ do: 'send', conversation: c, turn, message: `msg_${turn}`, words: ASKS.reply('FIG'), limits: { usd: 1, steps: 40, more: { usd: 2, steps: 80 } } });
      expect(sent.ok, `a send with a bigger budget was refused: ${sent.ok ? '' : `${sent.why}: ${sent.says}`}`);
      const end = await t.ended(c, turn);
      expect(end.outcome === 'done', `the turn with a bigger budget ended ${end.outcome}`);
      expect(!t.bench.heard(c).some((f) => f.event.kind === 'turn.grew'), 'a turn of one answer said it grew');
    },
  ],
  [
    'a send the host already took begins nothing when it comes again',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const first = await t.turn(c, ASKS.reply('ONCE'));
      const again = await t.bench.ask({ do: 'send', conversation: c, turn: first.turn, message: `msg_${first.turn}`, words: ASKS.reply('ONCE') });
      expect(again.ok, `the same send, sent again, was refused: ${again.ok ? '' : `${again.why}: ${again.says}`}`);
      const next = await t.turn(c, ASKS.reply('NEXT'));
      expect(next.outcome === 'done' && next.said.includes('NEXT'), `the turn after ended ${next.outcome} and said "${next.said}"`);
      const began = t.bench.heard(c).filter((f) => f.event.kind === 'turn.started' && f.event.turn === first.turn).length;
      expect(began === 1, `the turn began ${began} times, and it was sent as one turn`);
    },
  ],
  [
    'a turn the agent begins itself is told as a turn of its own',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const first = await t.turn(c, ASKS.later('WOKE'));
      expect(first.outcome === 'done', `the turn that left work running ended ${first.outcome}`);
      const began = await t.bench.event(c, 'turn.started', (e) => e.turn !== first.turn);
      expect(began.event.turn.startsWith(OWN_TURN) && began.event.message === '', `the agent's own turn was named ${began.event.turn} for message "${began.event.message}"`);
      const end = await t.ended(c, began.event.turn);
      expect(end.outcome === 'done' && end.said.includes('WOKE'), `the agent's own turn ended ${end.outcome} and said "${end.said}"`);
    },
  ],
  [
    'a tool call is shown as it starts and as it ends',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      const { turn, outcome, said } = await t.turn(c, ASKS.shell('MARCO'));
      expect(outcome === 'done' && said.includes('MARCO'), `the turn ended ${outcome} and said "${said}"`);
      const heard = t.bench.heard(c);
      const began = heard.find((f) => f.event.kind === 'tool.started' && f.event.turn === turn);
      expect(began?.event.kind === 'tool.started', 'the turn ran a shell command and no tool.started said so');
      const call = began.event.call;
      const done = heard.find((f) => f.event.kind === 'tool.ended' && f.event.call === call);
      expect(done?.event.kind === 'tool.ended' && began.n < done.n, 'no tool.ended followed the call that started');
      expect(!done.event.error && done.event.output.includes('MARCO'), `the call answered "${done.event.output}"`);
    },
  ],
  [
    'stream sends again what came after a place',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      await t.turn(c, ASKS.reply('ECHO'));
      const first = [...t.bench.heard(c)];
      const all = await t.bench.ask({ do: 'stream', conversation: c, after: 0 });
      if (t.cannot('stream')) return refused(all, 'cannot', 'a stream on a host that said it cannot');
      expect(all.ok && all.at === first.length, `stream answered place ${all.ok ? all.at : 'none'}, and ${first.length} events were sent`);
      const twice = await t.bench.until('the events sent again', () => (t.bench.heard(c).length >= first.length * 2 ? t.bench.heard(c) : undefined));
      expect(JSON.stringify(twice.slice(first.length)) === JSON.stringify(first), 'the events sent again differ from the first time');
      const none = await t.bench.ask({ do: 'stream', conversation: c, after: first.length });
      expect(none.ok && none.gap === undefined, 'a stream from the newest place was refused');
    },
  ],
  [
    'stop ends the session, says so, and closes the conversation',
    async (t) => {
      const c = t.fresh();
      await t.start(c);
      await t.turn(c, ASKS.reply('LAST'));
      const stop = await t.bench.ask({ do: 'stop', conversation: c });
      t.closed(c);
      expect(stop.ok, 'stop was refused');
      const end = t.bench.heard(c).at(-1);
      expect(end?.event.kind === 'session.ended' && end.event.why === 'stopped', 'no session.ended came before the reply to stop');
      refused(await t.bench.ask({ do: 'send', conversation: c, turn: 'trn_closed', message: 'msg_closed', words: 'Hello' }), 'no-conversation', 'a send to a stopped conversation');
    },
  ],
  [
    'resume goes on knowing what was said',
    async (t) => {
      const c = t.fresh();
      const { session } = await t.start(c);
      await t.turn(c, ASKS.reply('FIRST'));
      await t.bench.ask({ do: 'stop', conversation: c });
      const back = await t.resume(c, session);
      expect(back.ok, `resume was refused: ${back.ok ? '' : back.says}`);
      expect(back.session === session && back.at === 0, 'resume answered another session, or a place past 0');
      const { outcome, said } = await t.turn(c, ASKS.recall);
      expect(outcome === 'done' && said.includes('FIRST'), `the resumed session was asked the first word and said "${said}"`);
    },
  ],
  [
    "a session outlives the host's process",
    async (t) => {
      const c = t.fresh();
      const { session } = await t.start(c);
      await t.turn(c, ASKS.reply('KEPT'));
      await t.tidy();
      await t.reopen();
      const back = await t.resume(c, session);
      expect(back.ok, `a new process of the host refused the session: ${back.ok ? '' : back.says}`);
      const { said } = await t.turn(c, ASKS.recall);
      expect(said.includes('KEPT'), `the session was asked the first word in a new process and said "${said}"`);
    },
  ],
  [
    'resume of a session the host does not hold is refused',
    async (t) => refused(await t.resume(t.fresh(), 'ses_never_held'), 'no-session', 'a resume of a session nobody started'),
  ],
  [
    "another person's conversation is refused",
    async (t) => {
      const c = t.fresh();
      refused(await t.bench.ask({ do: 'start', conversation: c, person: STRANGER, name: 'Not this host' }), 'not-yours', "a start for another person's conversation");
      refused(await t.bench.ask({ do: 'resume', conversation: c, person: STRANGER, name: 'Not this host', session: 'ses_any' }), 'not-yours', "a resume of another person's conversation");
      refused(await t.bench.ask({ do: 'send', conversation: c, turn: 'trn_stranger', message: 'msg_stranger', words: 'Hello' }), 'no-conversation', 'a send to the conversation that was refused');
    },
  ],
  [
    'two conversations run at once and stay apart',
    async (t) => {
      const [a, b] = [t.fresh(), t.fresh()];
      await Promise.all([t.start(a), t.start(b)]);
      const [ta, tb] = [await t.send(a, ASKS.reply('ALPHA')), await t.send(b, ASKS.reply('BETA'))];
      const [ea, eb] = await Promise.all([t.ended(a, ta), t.ended(b, tb)]);
      expect(ea.said.includes('ALPHA') && !ea.said.includes('BETA'), `the first conversation said "${ea.said}"`);
      expect(eb.said.includes('BETA') && !eb.said.includes('ALPHA'), `the second conversation said "${eb.said}"`);
      expect(t.bench.heard(a)[0]?.n === 1 && t.bench.heard(b)[0]?.n === 1, 'each conversation counts its own events from 1');
    },
  ],
  [
    'a command with a field the host does not know is taken, as a newer hub sends it',
    async (t) => {
      const c = t.fresh();
      const r = await t.bench.ask({ do: 'start', conversation: c, person: t.o.person, name: 'Host contract suite', ...{ later: { from: 'a newer hub' } } });
      expect(r.ok, `a start with a field this host does not know was refused: ${r.ok ? '' : `${r.why}: ${r.says}`}`);
      const turn = `trn_newer_${t.fresh()}`;
      const sent = await t.bench.ask({ do: 'send', conversation: c, turn, message: `msg_${turn}`, words: ASKS.reply('NEWER'), ...{ later: [1, 2] } });
      expect(sent.ok, `a send with a field this host does not know was refused: ${sent.ok ? '' : `${sent.why}: ${sent.says}`}`);
      const { outcome, said } = await t.ended(c, turn);
      expect(outcome === 'done' && said.includes('NEWER'), `the turn ended ${outcome} and said "${said}"`);
    },
  ],
  [
    'a host that named files takes a send that names them by their path at the hub',
    async (t) => {
      if (!t.can('files')) return;
      const c = t.fresh();
      await t.start(c);
      const turn = `trn_files_${t.fresh()}`;
      const files = [{ name: 'notes.txt', type: 'text/plain', size: 5, path: `/api/sprout/conversations/${c}/attachments/att_suite` }];
      const sent = await t.bench.ask({ do: 'send', conversation: c, turn, message: `msg_${turn}`, words: ASKS.reply('FILED'), files });
      expect(sent.ok, `a send with files was refused: ${sent.ok ? '' : `${sent.why}: ${sent.says}`}`);
      expect((await t.ended(c, turn)).outcome === 'done', 'the turn with files did not end done');
    },
  ],
  [
    'a host that named switch moves a session to what a send says its turn runs on, and the session keeps what was said',
    async (t) => {
      if (!t.can('switch')) return;
      const c = t.fresh();
      await t.start(c);
      const [first, moved] = [`trn_first_${t.fresh()}`, `trn_moved_${t.fresh()}`];
      expect((await t.bench.ask({ do: 'send', conversation: c, turn: first, message: `msg_${first}`, words: ASKS.reply('KEPT') })).ok, 'a send was refused');
      await t.ended(c, first);
      const sent = await t.bench.ask({ do: 'send', conversation: c, turn: moved, message: `msg_${moved}`, words: ASKS.recall, runs: { model: 'default', effort: 'low' } });
      expect(sent.ok, `a send that says what its turn runs on was refused: ${sent.ok ? '' : `${sent.why}: ${sent.says}`}`);
      const { outcome, said } = await t.ended(c, moved);
      expect(outcome === 'done' && said.includes('KEPT'), `the turn that moved ended ${outcome} and said "${said}"`);
    },
  ],
  [
    'a host that named hold says work a turn left goes on, and takes a settle for a conversation that is closed',
    async (t) => {
      if (!t.can('hold')) return;
      const c = t.fresh();
      await t.start(c);
      const turn = `trn_hold_${t.fresh()}`;
      const sent = await t.bench.ask({ do: 'send', conversation: c, turn, message: `msg_${turn}`, words: ASKS.later('HELD'), hold: true });
      expect(sent.ok, `a send with hold was refused: ${sent.ok ? '' : `${sent.why}: ${sent.says}`}`);
      await t.ended(c, turn);
      const end = t.bench.heard(c).find((f) => f.event.kind === 'turn.ended')?.event;
      expect(end?.kind === 'turn.ended' && end.running === true, 'a turn that left a command running did not say so');
      await t.bench.ask({ do: 'stop', conversation: c });
      const settled = await t.bench.ask({ do: 'settle', conversation: c });
      expect(settled.ok, `a settle of a closed conversation was refused: ${settled.ok ? '' : `${settled.why}: ${settled.says}`}`);
    },
  ],
  [
    'a host that named names takes a marked start, and a rename of a conversation that is closed',
    async (t) => {
      if (!t.can('names')) return;
      const c = t.fresh();
      const started = await t.bench.ask({ do: 'start', conversation: c, person: t.o.person, name: 'The till', mark: '🌱' });
      expect(started.ok, `a start with a mark was refused: ${started.ok ? '' : `${started.why}: ${started.says}`}`);
      await t.bench.ask({ do: 'stop', conversation: c });
      const renamed = await t.bench.ask({ do: 'rename', conversation: c, name: 'The counter', mark: '🌱' });
      expect(renamed.ok, `a rename of a closed conversation was refused: ${renamed.ok ? '' : `${renamed.why}: ${renamed.says}`}`);
    },
  ],
  [
    'a frame that is no command is refused',
    async (t) => {
      refused(await t.bench.raw(JSON.stringify({ do: 'dance', id: 'bad_verb', conversation: t.fresh() }), 'bad_verb'), 'bad-frame', 'a verb the contract does not have');
      refused(await t.bench.raw(JSON.stringify({ do: 'send', id: 'bad_send', conversation: t.fresh(), words: 'Hello' }), 'bad_send'), 'bad-frame', 'a send that names no turn');
      refused(await t.bench.raw('this line is not a frame', ''), 'bad-frame', 'a line that is not JSON');
      const bytes = { do: 'send', id: 'bad_bytes', conversation: t.fresh(), turn: 'trn_bytes', message: 'msg_bytes', words: 'Hello', files: [{ name: 'a.png', type: 'image/png', size: 3, path: '/a.png', data: 'AAAA' }] };
      refused(await t.bench.raw(JSON.stringify(bytes), 'bad_bytes'), 'bad-frame', "a send that carries a file's bytes");
    },
  ],
  [
    'a conversation that is not open is refused',
    async (t) => {
      const c = t.fresh();
      refused(await t.bench.ask({ do: 'send', conversation: c, turn: 'trn_none', message: 'msg_none', words: 'Hello' }), 'no-conversation', 'a send');
      refused(await t.bench.ask({ do: 'interrupt', conversation: c }), 'no-conversation', 'an interrupt');
      refused(await t.bench.ask({ do: 'stream', conversation: c, after: 0 }), 'no-conversation', 'a stream');
      refused(await t.bench.ask({ do: 'stop', conversation: c }), 'no-conversation', 'a stop');
    },
  ],
];

/** Runs every case against a host, one after another on one wire, and answers which passed. */
export async function runSuite(o: SuiteOptions): Promise<SuiteReport> {
  const t = new Run(o);
  const passed: string[] = [];
  const failed: { name: string; why: string }[] = [];
  const log = o.log ?? (() => undefined);
  await t.reopen();
  try {
    for (const [name, run] of CASES) {
      if (o.only && !name.includes(o.only)) continue;
      try {
        await run(t);
        passed.push(name);
        log(`pass  ${name}`);
      } catch (err) {
        const why = err instanceof Failed ? err.message : `the suite itself failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
        failed.push({ name, why });
        log(`FAIL  ${name}\n      ${why}`);
      }
      // A case that left a turn running, or a host that stopped answering, must not fail the next case: it gets a process of its own.
      await t.tidy().catch(() => t.reopen());
    }
  } finally {
    await t.bench.close();
  }
  return { passed, failed };
}
