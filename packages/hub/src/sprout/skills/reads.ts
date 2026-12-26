/**
 * Keeps each estate's skills as its marketplace has them (VAN-5042 point
 * 16): read at once when an admin changes Sprout's settings, and again
 * every few minutes, so a conversation that starts takes the newest. A read
 * that finds nothing new writes nothing. Two copies that read at once save
 * the same versions once each skill's lock lets them.
 */
import type { AppContext } from '../../context.ts';
import { SPROUT_SETTINGS_CHANNEL } from '../settings.ts';
import { syncMarketplace } from './marketplace.ts';
import { noProving } from '../../proving/org.ts';

/** How often a copy reads each marketplace for changes. */
const EVERY_MS = 5 * 60_000;

export interface SkillReads {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function skillReads(ctx: AppContext): SkillReads {
  let unlisten: (() => Promise<void>) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const busy = new Set<string>();
  const readOrg = async (orgId: string): Promise<void> => {
    if (busy.has(orgId)) return;
    busy.add(orgId);
    try {
      await syncMarketplace(ctx, orgId);
    } catch (err) {
      ctx.log.error('sprout.skills.read.failed', { orgId, error: err });
    } finally {
      busy.delete(orgId);
    }
  };
  const readAll = async (): Promise<void> => {
    const orgs = await ctx.db.query<{ id: string }>(`select id from orgs where ${noProving('id')} and settings->'sprout'->'skills'->'marketplace' is not null`);
    for (const o of orgs) await readOrg(o.id);
  };
  return {
    async start() {
      unlisten = await ctx.db.listen(SPROUT_SETTINGS_CHANNEL, (orgId) => void readOrg(orgId));
      timer = setInterval(() => void ctx.load.loop('sprout skills', readAll).catch((err: unknown) => ctx.log.error('sprout.skills.read.failed', { error: err })), EVERY_MS);
      void ctx.load.loop('sprout skills', readAll).catch((err: unknown) => ctx.log.error('sprout.skills.read.failed', { error: err }));
    },
    async stop() {
      if (timer) clearInterval(timer);
      await unlisten?.();
    },
  };
}
