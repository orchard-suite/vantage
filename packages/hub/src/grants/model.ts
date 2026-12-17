/**
 * The acts a person may grant their agents, as their settings page lists
 * them: each act, whether it is granted, and what was last done under it;
 * then what no grant reaches, and why.
 */
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { GRANT_ACTS, GRANT_WORDS, KEPT, type GrantAct } from './acts.ts';
import { grantsOf, grantUses } from './store.ts';

export interface GrantLine {
  readonly act: GrantAct;
  /** What the agent may do, in words. */
  readonly words: string;
  /** The grant in force, when there is one. */
  readonly grant?: { readonly number: number; readonly line: string };
}

export interface GrantsModel {
  readonly acts: readonly GrantLine[];
  readonly kept: readonly string[];
}

export async function grantsModel(db: Db, orgId: string, userId: string): Promise<GrantsModel> {
  const live = (await grantsOf(db, orgId, userId)).filter((g) => !g.revokedAt && g.agentId === null);
  const acts = await Promise.all(
    GRANT_ACTS.map(async (act): Promise<GrantLine> => {
      const g = live.find((x) => x.act === act);
      if (!g) return { act, words: GRANT_WORDS[act] };
      const last = g.uses ? (await grantUses(db, g.id, 1))[0] : undefined;
      const line = `Granted ${dayOf(new Date(g.grantedAt))}. ${g.uses ? `Used ${g.uses} ${g.uses === 1 ? 'time' : 'times'}, last ${dayOf(new Date(g.usedAt!))}${last ? `: ${last.what}` : ''}.` : 'Not used yet.'}`;
      return { act, words: GRANT_WORDS[act], grant: { number: g.number, line } };
    }),
  );
  return { acts, kept: KEPT.map((k) => `${k.act[0]!.toUpperCase()}${k.act.slice(1)}: ${k.why}.`) };
}
