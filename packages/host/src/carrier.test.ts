import { describe, expect, test } from 'bun:test';
import { carry, eventData, hubLine, LineRefused, type Line } from './carrier.ts';
import { encode, parseFromHost, isEvent, isHello, isReply, type Command, type FromHost } from './contract.ts';
import { ReferenceHost } from './reference.ts';
import { ASKS } from './test-agent.ts';
import { Lines } from './wire.ts';

const PERSON = 'ada@example.com';

/** A hub's end of a line, in memory: what came up, and a way to send a command down. */
function hub(o: { failUp?: number; refuseUp?: boolean } = {}) {
  const up: string[][] = [];
  const frames: FromHost[] = [];
  const opened: number[] = [];
  let down = new Lines();
  let failing = o.failUp ?? 0;
  const line: Line = {
    async up(lines) {
      if (o.refuseUp) throw new LineRefused(403, 'hosts are off');
      if (failing-- > 0) throw new Error('the network dropped');
      up.push([...lines]);
      for (const l of lines) {
        const f = parseFromHost(l);
        if (f) frames.push(f);
      }
    },
    async *down(signal) {
      opened.push(frames.length);
      const mine = (down = new Lines());
      signal.addEventListener('abort', () => mine.end(), { once: true });
      yield* mine;
    },
  };
  const send = (c: Command): void => down.push(encode(c));
  const until = async (ok: () => boolean, ms = 3000): Promise<void> => {
    const end = Date.now() + ms;
    while (!ok()) {
      if (Date.now() > end) throw new Error(`the hub had only: ${JSON.stringify(frames)}`);
      await Bun.sleep(5);
    }
  };
  return { line, up, frames, opened, send, until, drop: () => down.end() };
}

const START: Command = { do: 'start', id: 'c1', conversation: 'cnv_1', person: PERSON, name: 'A chat' };
const SEND: Command = { do: 'send', id: 'c2', conversation: 'cnv_1', turn: 'trn_1', message: 'msg_1', words: ASKS.reply('PLUM') };

describe('the carrier', () => {
  test("sends the host's hello before it lets a command through, then carries both ways in order", async () => {
    const h = hub();
    const stop = new AbortController();
    const done = carry({ start: () => new ReferenceHost({ person: PERSON }).open(), line: h.line, signal: stop.signal, retryMs: 10 });
    await h.until(() => h.opened.length === 1);
    // The line down opened only after the hello was up.
    expect(h.opened).toEqual([1]);
    expect(isHello(h.frames[0]!)).toBe(true);
    h.send(START);
    h.send(SEND);
    await h.until(() => h.frames.some((f) => isEvent(f) && f.event.kind === 'turn.ended'));
    expect(h.frames.filter(isReply).map((r) => [r.re, r.ok])).toEqual([['c1', true], ['c2', true]]);
    expect(h.frames.filter(isEvent).map((e) => e.n)).toEqual([1, 2, 3, 4]);
    stop.abort();
    expect(await done).toBe('ended');
  });

  test('what the hub did not take goes up again, in order, and a quiet line beats', async () => {
    const h = hub({ failUp: 2 });
    const stop = new AbortController();
    const done = carry({ start: () => new ReferenceHost({ person: PERSON }).open(), line: h.line, signal: stop.signal, retryMs: 5, beatMs: 20 });
    await h.until(() => h.frames.length === 1);
    expect(isHello(h.frames[0]!)).toBe(true);
    const before = h.up.length;
    await h.until(() => h.up.length > before);
    expect(h.up.at(-1)).toEqual([]);
    stop.abort();
    await done;
  });

  test('a line down that drops is opened again, and the host goes on', async () => {
    const h = hub();
    const stop = new AbortController();
    const done = carry({ start: () => new ReferenceHost({ person: PERSON }).open(), line: h.line, signal: stop.signal, retryMs: 5 });
    await h.until(() => h.opened.length === 1);
    h.send(START);
    await h.until(() => h.frames.filter(isReply).length === 1);
    h.drop();
    await h.until(() => h.opened.length === 2);
    h.send(SEND);
    await h.until(() => h.frames.some((f) => isEvent(f) && f.event.kind === 'turn.ended'));
    stop.abort();
    await done;
  });

  test("a hub that refuses the line ends the host's process, and the carrier says so", async () => {
    const h = hub({ refuseUp: true });
    let closed = false;
    const host = new ReferenceHost({ person: PERSON });
    const start = () => {
      const w = host.open();
      return { ...w, lines: w.lines, close: async () => void ((closed = true), await w.close()) };
    };
    expect(await carry({ start, line: h.line, signal: new AbortController().signal, retryMs: 5 })).toBe('refused');
    expect(closed).toBe(true);
    expect(h.opened).toEqual([]);
  });

  test('a host that ends ends the carrier, with all it said sent', async () => {
    const h = hub();
    const lines = new Lines();
    lines.push(encode({ hello: 1, agent: 'scripted', person: PERSON }));
    lines.push(encode({ re: 'c9', ok: true }));
    lines.end();
    expect(await carry({ start: () => ({ send: () => undefined, lines, close: async () => undefined }), line: h.line, signal: new AbortController().signal, retryMs: 5 })).toBe('ended');
    expect(h.frames.length).toBe(2);
  });
});

describe("a machine's line to a hub", () => {
  const stream = (text: string): Response => new Response(new Blob([text]).stream(), { headers: { 'content-type': 'text/event-stream' } });

  test('reads the frames of an event stream, and passes over what is not one', async () => {
    const body = new Blob([': connected\n\nretry: 1000\n\nid: 4\ndata: {"do":"stop"}\n\n: ping\n\nid: 5\ndata: {"do":"interrupt"}\n\n']).stream();
    const got: string[] = [];
    for await (const f of eventData(body)) got.push(f);
    expect(got).toEqual(['{"do":"stop"}', '{"do":"interrupt"}']);
  });

  test('calls the hub as its person, and tells a refusal from a fault', async () => {
    const calls: { url: string; method: string; auth: string | null; body: string }[] = [];
    let answer: () => Response = () => Response.json({ ok: true });
    const line = hubLine({
      url: 'https://hub.example/',
      token: 'tok_1',
      machine: 'studio mac',
      fetch: async (url, init) => {
        calls.push({ url, method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('authorization'), body: String(init?.body ?? '') });
        return answer();
      },
    });
    await line.up(['{"hello":1}']);
    expect(calls[0]).toEqual({ url: 'https://hub.example/api/v1/hosts/studio%20mac/frames', method: 'POST', auth: 'Bearer tok_1', body: '{"lines":["{\\"hello\\":1}"]}' });
    answer = () => stream('data: {"do":"stop"}\n\n');
    const got: string[] = [];
    for await (const f of line.down(new AbortController().signal)) got.push(f);
    expect(got).toEqual(['{"do":"stop"}']);
    expect(calls[1]).toMatchObject({ method: 'GET', auth: 'Bearer tok_1' });
    answer = () => Response.json({ error: 'forbidden', message: 'hosts are off' }, { status: 403 });
    expect(line.up([])).rejects.toBeInstanceOf(LineRefused);
    answer = () => Response.json({ error: 'unavailable' }, { status: 503 });
    const fault = await line.up([]).catch((e: unknown) => e);
    expect(fault).toBeInstanceOf(Error);
    expect(fault).not.toBeInstanceOf(LineRefused);
  });
});
