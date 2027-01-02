/**
 * Sprout writes the explanations no agent is there to write (VAN-0014
 * point 7), inside a copy that runs Sprout: every couple of seconds it
 * takes the Explain presses that wait (desk/explain.ts) and writes each,
 * on Sprout's own model and the hub's one credential, with no tools and
 * one turn. It writes the summaries of items people opened the same way
 * (desk/summary.ts), and of approvals people hold (desk/approval-explain.ts),
 * each in a pass of its own, so none holds another up.
 * A person pressed and is reading the page, so the look is often; each is
 * one small query that nearly always finds nothing.
 */
import type { AppContext } from '../context.ts';
import { approvalPass } from '../desk/approval-explain.ts';
import { explainPass } from '../desk/explain.ts';
import type { ExplainRun } from '../desk/explain-write.ts';
import { summaryPass } from '../desk/summary.ts';
import { draftPass } from '../service-desk/draft.ts';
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

/** What people wait on, each a pass of its own by the name the load ledger keeps. */
const PASSES: Readonly<Record<string, (ctx: AppContext, o: ExplainRun) => Promise<number>>> = { 'card explains': explainPass, 'item summaries': summaryPass, 'approval explains': approvalPass, 'reply drafts': draftPass };

export function explains(ctx: AppContext, ask: ReadAsk = sdkAsk(ctx)): Explains {
  let timer: ReturnType<typeof setInterval> | undefined;
  const busy = new Map<string, Promise<unknown>>();
  const look = (): void => {
    if (!sproutConfigured(ctx.config)) return;
    for (const [name, pass] of Object.entries(PASSES)) {
      if (busy.has(name)) continue;
      busy.set(
        name,
        ctx.load
          .loop(name, () => pass(ctx, { ask, model: readModel(ctx.config.AI_MODEL) }), { apart: true })
          .catch((err: unknown) => ctx.log.error('card.explains.failed', { pass: name, error: err }))
          .finally(() => busy.delete(name)),
      );
    }
  };
  return {
    async start() {
      timer = setInterval(look, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await Promise.all(busy.values());
    },
  };
}
