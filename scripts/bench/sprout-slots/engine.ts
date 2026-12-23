#!/usr/bin/env bun
/**
 * Sprout's engine for the slots bench: the hub's own engine, built as
 * `hub engine` builds it, with a stand-in where Claude Code would run.
 * Each session is a process of its own that holds memory while it lives
 * and works a core while its turn runs (`session.ts`), so a full engine
 * weighs on the machine as a real one does and no model is called.
 *
 *   BENCH_SESSION_MB=250 BENCH_TURN_MS=4000 bun scripts/bench/sprout-slots/engine.ts
 *
 * It reads the hub's settings from the environment, as `hub engine` does.
 */
import { join } from 'node:path';
import { loadConfig } from '../../../packages/hub/src/config.ts';
import { createLogger } from '../../../packages/hub/src/log.ts';
import { buildContext } from '../../../packages/hub/src/main.ts';
import { observeSprout } from '../../../packages/hub/src/metrics.ts';
import { line } from '../../../packages/hub/src/sprout/slots.ts';
import { createSproutEngine } from '../../../packages/hub/src/sprout/engine.ts';
import type { Session, StartSession } from '../../../packages/hub/src/sprout/session.ts';
import { blockStart, done, init, messageStart, textDelta } from '../../../packages/hub/src/sprout/testing.ts';

/** One message of Claude Code's, as a session hands it to the run. */
type Message = Session extends AsyncIterable<infer M> ? M : never;

const megabytes = Number(process.env['BENCH_SESSION_MB'] ?? 250);
const turnMs = Number(process.env['BENCH_TURN_MS'] ?? 4000);

/** Messages handed over as they come, until the end. */
class Feed<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private waiting: ((r: IteratorResult<T>) => void) | undefined;
  private ended = false;

  push(v: T): void {
    if (this.ended) return;
    const w = this.waiting;
    this.waiting = undefined;
    if (w) w({ value: v, done: false });
    else this.items.push(v);
  }

  end(): void {
    this.ended = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = undefined;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const v = this.items.shift();
        if (v !== undefined) return Promise.resolve({ value: v, done: false });
        if (this.ended) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const text = new TextDecoder();
  let rest = '';
  const reader = stream.getReader();
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return;
    rest += text.decode(chunk.value, { stream: true });
    for (let at = rest.indexOf('\n'); at >= 0; at = rest.indexOf('\n')) {
      yield rest.slice(0, at);
      rest = rest.slice(at + 1);
    }
  }
}

const standIn: StartSession = async (input, o) => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'session.ts'), String(megabytes)], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
  const said = linesOf(child.stdout);
  // The session holds its memory before it takes a turn, as Claude Code has started before it reads one.
  await said.next();
  const out = new Feed<Message>();
  void (async () => {
    for await (const _message of input) {
      out.push(init(o.model ?? 'stand-in'));
      out.push(messageStart());
      out.push(blockStart(0, 'text'));
      child.stdin.write(`${turnMs}\n`);
      await child.stdin.flush();
      for (;;) {
        const line = await said.next();
        if (line.done || line.value === 'done') break;
        if (line.value === 'word') out.push(textDelta(0, 'Working.'));
      }
      out.push(done(0));
    }
    out.end();
  })();
  return {
    [Symbol.asyncIterator]: () => out[Symbol.asyncIterator](),
    interrupt: async () => undefined,
    setModel: async () => undefined,
    setEffort: async () => undefined,
    setPermissionMode: async () => undefined,
    close: () => {
      child.kill();
      out.end();
    },
  };
};

const config = loadConfig();
const log = createLogger(config.LOG_LEVEL, undefined, { service: 'vantage-hub', cmd: 'engine' });
const ctx = await buildContext(config, log, 'engine');
const engine = createSproutEngine(ctx, { start: standIn });
observeSprout(engine.load, () => line(ctx.db));
await engine.start();
process.stdout.write('ready\n');
process.on('SIGTERM', () => {
  void (async () => {
    await engine.stop();
    await ctx.close();
    process.exit(0);
  })();
});
