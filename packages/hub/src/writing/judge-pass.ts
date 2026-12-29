/** A pass of the hub's judge on a timer, one at a time in the whole hub, on the hub's own model credential (title-judge.ts). When it is next due is kept in the database: however many copies of the worker run, one of them reads, and a release that replaces them all never starts the wait over. A hub with no model credential runs none. */
import type { AppContext } from '../context.ts';
import { jsonAsk, type JsonAsk } from './title-judge.ts';

export interface JudgePass {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** The longest a copy waits before it looks again whether a pass is due. */
const LOOK_MS = 60_000;
/** How long a pass is held for the copy that took it. One that dies in the middle leaves it to the next copy after this. */
const HELD_MS = 15 * 60_000;

/** Runs the pass when it is due and no other copy took it. Answers whether it ran. */
export async function passWhenDue(ctx: Pick<AppContext, 'db'>, name: string, everyMs: number, run: () => Promise<unknown>): Promise<boolean> {
  const took = await ctx.db.query(
    `insert into judge_passes (pass, next_at) values ($1, now() + make_interval(secs => $2))
     on conflict (pass) do update set next_at = excluded.next_at where judge_passes.next_at <= now() returning pass`,
    [name, HELD_MS / 1000],
  );
  if (!took.length) return false;
  try {
    await run();
  } finally {
    await ctx.db.query('update judge_passes set next_at = now() + make_interval(secs => $2) where pass = $1', [name, everyMs / 1000]);
  }
  return true;
}

export function judgePass(ctx: AppContext, name: string, everyMs: number, run: (ask: JsonAsk) => Promise<unknown>): JudgePass {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const tick = (): void => {
    const ask = jsonAsk(ctx);
    if (busy || !ask) return;
    busy = ctx.load
      .loop(name, () => passWhenDue(ctx, name, everyMs, () => run(ask)), { apart: true })
      .catch((err: unknown) => ctx.log.error('judge.pass.failed', { pass: name, error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      timer = setInterval(tick, Math.min(everyMs, LOOK_MS));
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
