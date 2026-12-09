/**
 * The check a new version of the estate's layer passes before it goes live
 * (VAN-5042 point 14): Sprout's own eval cases, run under the new layer on
 * hubs in memory, one run at a time, inside a copy that runs Sprout. Every
 * case must score at least the eval gate's floor. A check the machinery
 * stopped (a usage limit, a failed model call) judges nothing: the version
 * waits and is taken again later.
 */
import { hostname } from 'node:os';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { sproutConfigured } from './credential.ts';
import { credentialSettings, runSuite, type SuiteOptions, type SuiteResult } from './evals/run.ts';
import { claimCheck, renewCheck, settleCheck, SPROUT_LAYER_CHANNEL, type CaseVerdict, type LayerRow, type LayerVerdict } from './layers.ts';

/** The lowest score a case may take under a new layer: the eval gate's floor (VAN-5014). */
export const LAYER_BAR = 0.5;
/** How long a copy holds a check before another may take it, renewed while it runs. */
const HOLD_MS = 10 * 60_000;
/** How long a check the machinery stopped waits before it is taken again. */
const RETRY_MS = 15 * 60_000;

/** What a suite's results say of a layer: a pass, a fail, or nothing when a run faulted. */
export function verdictOf(result: SuiteResult, bar = LAYER_BAR): LayerVerdict | { readonly fault: string } {
  const fault = result.cases.flatMap((c) => c.runs.flatMap((r) => (r.fault ? [`${c.name}: ${r.fault}`] : [])))[0];
  if (fault) return { fault };
  const cases: CaseVerdict[] = result.cases.map((c) => {
    const scores = c.runs.flatMap((r) => (r.score === undefined ? [] : [r.score]));
    const score = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const failed = [...new Set(c.runs.flatMap((r) => (r.verdicts ?? []).filter((v) => !v.pass).map((v) => `${v.name}: ${v.why}`)))];
    return { name: c.name, score, ...(failed.length ? { failed } : {}) };
  });
  return { pass: cases.every((c) => (c.score ?? 0) >= bar), bar, cases };
}

export interface LayerChecks {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface CheckOptions {
  /** Runs the suite; the real one when absent. */
  readonly run?: (o: SuiteOptions) => Promise<SuiteResult>;
}

/** Checks each new estate version, one at a time, in this copy. */
export function layerChecks(ctx: AppContext, o: CheckOptions = {}): LayerChecks {
  const checker = `${hostname()}:${process.pid}:${randomId().slice(0, 8)}`;
  const run = o.run ?? runSuite;
  const log = ctx.log.child({ surface: 'sprout-layer', checker });
  let busy: Promise<void> | undefined;
  let again = false;
  let stopped = false;
  let unlisten: (() => Promise<void>) | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  const checkOne = async (row: LayerRow): Promise<void> => {
    const started = performance.now();
    log.info('sprout.layer.check.start', { layer: row.id, version: row.version });
    const keep = setInterval(() => void renewCheck(ctx.db, row.id, checker, HOLD_MS).catch(() => undefined), HOLD_MS / 3);
    try {
      const v = verdictOf(await run({ credential: credentialSettings(ctx.config), estate: row.text, runs: 1, atOnce: 1, ownEstateOnly: true }));
      if ('fault' in v) {
        log.warn('sprout.layer.check.fault', { layer: row.id, version: row.version, fault: v.fault });
        await ctx.db.query("update sprout_layers set checker_until = now() + ($2 || ' milliseconds')::interval where id = $1 and checker = $3", [row.id, String(RETRY_MS), checker]);
        return;
      }
      const state = await settleCheck(ctx.db, row.id, checker, v);
      log.info('sprout.layer.check.end', { layer: row.id, version: row.version, state: state ?? 'replaced', pass: v.pass, ms: Math.round(performance.now() - started), cases: v.cases?.map((c) => `${c.name}=${c.score?.toFixed(2)}`).join(' ') });
      ctx.metrics.sproutLayerChecks.add(1, { outcome: state ?? 'replaced' });
    } finally {
      clearInterval(keep);
    }
  };

  const drain = async (): Promise<void> => {
    while (!stopped) {
      const row = await claimCheck(ctx.db, checker, HOLD_MS);
      if (!row) return;
      if (sproutConfigured(ctx.config)) await checkOne(row);
      else await settleCheck(ctx.db, row.id, checker, { pass: false, note: 'Sprout is not set up on this hub: it has no model credential to run its evals with' });
    }
  };

  const wake = (): void => {
    if (busy) {
      again = true;
      return;
    }
    busy = (async () => {
      do {
        again = false;
        await drain().catch((err: unknown) => log.error('sprout.layer.check.failed', { error: err }));
      } while (again && !stopped);
    })().finally(() => {
      busy = undefined;
    });
  };

  return {
    async start() {
      unlisten = await ctx.db.listen(SPROUT_LAYER_CHANNEL, wake);
      // A version whose copy stopped, or whose check the machinery stopped, is taken again.
      poll = setInterval(wake, RETRY_MS / 3);
      wake();
    },
    // A check under way is left to its hold: once it lapses, another copy takes the version again.
    async stop() {
      stopped = true;
      if (poll) clearInterval(poll);
      await unlisten?.();
    },
  };
}
