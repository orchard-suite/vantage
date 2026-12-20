/**
 * The words a record's ask is held to (VAN-0023). Apart from the ask's
 * shape in ask.ts, which the record's types read, so those types reach no
 * further than the shape: this check reads the organization's writing
 * settings, and through them most of the hub.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { titleFaults } from '../writing/title.ts';
import { writingSetting } from '../writing/settings.ts';
import { ASK_SHAPE, type RecordAsk } from './ask.ts';

/**
 * Refuses an agent's ask whose words would stop the person it asks: a key,
 * code, or the hub's inside words in its question or a choice, the faults
 * a title is held to (VAN-0023). A person's own words pass.
 */
export async function refuseHardAsk(ctx: AppContext, p: Principal, ref: string, ask: RecordAsk | null | undefined): Promise<void> {
  if (!ask || !isAgent(p) || p.mirror || p.module) return;
  const w = await writingSetting(ctx.db, p.orgId);
  for (const [where, text] of [['its question', ask.question], ...ask.choices.flatMap((c) => [[`the choice "${c.label}"`, c.label], [`the line of "${c.label}"`, c.line]])] as const) {
    const faults = titleFaults(w, text);
    if (faults.length) throw badRequest(`${ref} asks its person in words that would stop them: in ${where}, ${faults.join('; ')}. ${ASK_SHAPE}`);
  }
}
