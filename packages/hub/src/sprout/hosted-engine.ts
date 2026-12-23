/**
 * The engine with hosts beside it (ORC-0077). A conversation that runs on
 * a host is never the hub's own engine's to run: its message goes to its
 * host, and a stop interrupts the turn there. Every other conversation is
 * the engine's, as before.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { SproutEngine } from './engine.ts';
import { advance, answerHosted, interruptHosted } from './hosted.ts';
import { tellAway } from './hosted-away.ts';

/** How often a copy looks for conversations that wait on a machine it has not heard from. */
const AWAY_SWEEP_MS = 15_000;

/** `sweep`: this copy also says, as machines go quiet, which conversations wait on one. */
export function withHosts(ctx: AppContext, engine: SproutEngine, o: { readonly sweep: boolean }): SproutEngine {
  let sweep: ReturnType<typeof setInterval> | undefined;
  const hosted = async (id: string): Promise<boolean> => (await maybe(ctx.db, 'select 1 as hosted from sprout_conversations where id = $1 and host is not null', [id])) !== undefined;
  return {
    async wake(id) {
      if (await hosted(id)) await advance(ctx, id);
      else await engine.wake(id);
    },
    async control(id, c) {
      if (!(await hosted(id))) return engine.control(id, c);
      // A host's agent takes a stop and its person's answers; its model and its mode are its own.
      if (c.kind === 'stop') await interruptHosted(ctx, id, c.unless);
      if (c.kind === 'answer') await answerHosted(ctx, id, c.ask, c.answer);
    },
    async start() {
      await engine.start();
      if (o.sweep) sweep = setInterval(() => void ctx.load.loop('sprout away', () => tellAway(ctx)).catch((err: unknown) => ctx.log.error('sprout.host.sweep.failed', { error: err })), AWAY_SWEEP_MS);
    },
    async stop() {
      clearInterval(sweep);
      await engine.stop();
    },
    size: () => engine.size(),
    load: () => engine.load(),
  };
}
