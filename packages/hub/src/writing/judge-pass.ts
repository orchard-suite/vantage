/** A pass of the hub's judge on a timer, in a copy of the worker: one at a time, on the hub's own model credential (title-judge.ts). A hub with no model credential runs none. */
import type { AppContext } from '../context.ts';
import { jsonAsk, type JsonAsk } from './title-judge.ts';

export interface JudgePass {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function judgePass(ctx: AppContext, name: string, everyMs: number, run: (ask: JsonAsk) => Promise<unknown>): JudgePass {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const tick = (): void => {
    const ask = jsonAsk(ctx);
    if (busy || !ask) return;
    busy = ctx.load
      .loop(name, () => run(ask), { apart: true })
      .catch((err: unknown) => ctx.log.error('judge.pass.failed', { pass: name, error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      timer = setInterval(tick, everyMs);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
