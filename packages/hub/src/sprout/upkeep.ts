/**
 * What a copy that runs Sprout keeps up beside its sessions: checking each
 * new version of the estate's instructions (layer-check.ts), reading the
 * estate's skill marketplace (skills/reads.ts), and each person's morning
 * read of their Desk (desk-read-run.ts).
 */
import type { AppContext } from '../context.ts';
import { layerChecks } from './layer-check.ts';
import { skillReads } from './skills/reads.ts';
import { deskReads } from './desk-read-run.ts';

export interface SproutUpkeep {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function sproutUpkeep(ctx: AppContext): SproutUpkeep {
  const parts = [layerChecks(ctx), skillReads(ctx), deskReads(ctx)];
  return {
    start: async () => void (await Promise.all(parts.map((p) => p.start()))),
    stop: async () => void (await Promise.all(parts.map((p) => p.stop()))),
  };
}
