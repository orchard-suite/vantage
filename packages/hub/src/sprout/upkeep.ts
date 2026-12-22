/**
 * What a copy that runs Sprout keeps up beside its sessions: reading the
 * estate's skill marketplace (skills/reads.ts), each person's morning
 * read of their Desk (desk-read-run.ts), the explanations of cards no
 * agent is there to write (explain-run.ts), and the rewording of a hub's
 * titles while its admin has it on (desk/title-backlog.ts), and the
 * rewording of what records' people said (decisions/said-words.ts).
 */
import type { AppContext } from '../context.ts';
import { skillReads } from './skills/reads.ts';
import { deskReads } from './desk-read-run.ts';
import { explains } from './explain-run.ts';
import { titleBacklog } from '../desk/title-backlog.ts';
import { saidWords } from '../decisions/said-words.ts';

export interface SproutUpkeep {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function sproutUpkeep(ctx: AppContext): SproutUpkeep {
  const parts = [skillReads(ctx), deskReads(ctx), explains(ctx), titleBacklog(ctx), saidWords(ctx)];
  return {
    start: async () => void (await Promise.all(parts.map((p) => p.start()))),
    stop: async () => void (await Promise.all(parts.map((p) => p.stop()))),
  };
}
