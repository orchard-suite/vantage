/**
 * The tools on the runtime's shelf, as it tells the hub of them with its
 * templates (ORC-1023): each one's name, what it is for, and what it may do
 * at each level, in the runtime's words. Which person holds which stays
 * with the estate's Toolshed (ORC-0080 point 3); this only says what the
 * words of a pack mean.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { homeOf } from '../proving/org.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';

const said = z.string().default('').transform((s) => s.trim().slice(0, 600));
const ShelfLevelSchema = z.object({ name: z.string().trim().min(1).max(100), description: said, changes: z.boolean().default(false), sends_out: z.boolean().default(false) });
export const ShelfToolSchema = z.object({ id: z.string().trim().min(1).max(200), description: said, authority: said, product: said, levels: z.array(ShelfLevelSchema).max(50).default([]) });
export type ShelfTool = z.output<typeof ShelfToolSchema>;
export type ShelfLevel = ShelfTool['levels'][number];

const KEY = 'agents.shelf';

export async function keepShelf(db: Db, orgId: string, shelf: readonly ShelfTool[]): Promise<void> {
  const now = await orgSetting(db, orgId, KEY);
  if (!Bun.deepEquals(now, shelf)) await setOrgSetting(db, orgId, KEY, shelf);
}

/** Every tool on the shelf; none while the runtime has told of none. */
export async function shelfOf(db: Db, orgId: string): Promise<readonly ShelfTool[]> {
  const read = z.array(ShelfToolSchema).safeParse((await orgSetting(db, homeOf(orgId), KEY)) ?? []);
  return read.success ? read.data : [];
}

/** What a level lets a session do, as a person reads it: read, change things, or reach other people. */
export const mostOf = (l: Pick<ShelfLevel, 'changes' | 'sends_out'>): 'read' | 'change' | 'reach' => (l.sends_out ? 'reach' : l.changes ? 'change' : 'read');
