/**
 * What a copy that runs Sprout keeps up beside its sessions: reading the
 * estate's skill marketplace (skills/reads.ts), each person's morning
 * read of their Desk (desk-read-run.ts), and the explanations of cards no
 * agent is there to write (explain-run.ts).
 */
import type { AppContext } from '../context.ts';
import { skillReads } from './skills/reads.ts';
import { deskReads } from './desk-read-run.ts';
import { explains } from './explain-run.ts';

export interface SproutUpkeep {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function sproutUpkeep(ctx: AppContext): SproutUpkeep {
  const parts = [skillReads(ctx), deskReads(ctx), explains(ctx)];
  return {
    start: async () => void (await Promise.all(parts.map((p) => p.start()))),
    stop: async () => void (await Promise.all(parts.map((p) => p.stop()))),
  };
}
