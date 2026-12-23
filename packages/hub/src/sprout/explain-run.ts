/**
 * Sprout writes the explanations no agent is there to write (VAN-0014
 * point 7), inside a copy that runs Sprout: every couple of seconds it
 * takes the Explain presses that wait (desk/explain.ts) and writes each,
 * on Sprout's own model and the hub's one credential, with no tools and
 * one turn. A person pressed and is reading the card, so the look is
 * often; it is one small query on a table that is nearly always empty.
 */
import type { AppContext } from '../context.ts';
import { explainPass } from '../desk/explain.ts';
import { sproutConfigured } from './credential.ts';
import { sdkAsk } from './desk-read-run.ts';
import { readModel } from './read-model.ts';
import type { ReadAsk } from './desk-read.ts';

/** How often a copy looks for presses to write. */
const EVERY_MS = 2_000;

export interface Explains {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function explains(ctx: AppContext, ask: ReadAsk = sdkAsk(ctx)): Explains {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  const pass = (): void => {
    if (busy || !sproutConfigured(ctx.config)) return;
    busy = ctx.load
      .loop('card explains', () => explainPass(ctx, { ask, model: readModel(ctx.config.AI_MODEL) }), { apart: true })
      .catch((err: unknown) => ctx.log.error('card.explains.failed', { error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      timer = setInterval(pass, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
