/**
 * A personal job's run that ended joins its person's waiting turns
 * (JNL-5003): no job writes a journal day, so what a run said it found
 * reaches the journal through the journal job, like a turn a person
 * started. A job that starts from the journal (its turns or its saved
 * day) sends nothing, so the journal never feeds itself, and a fenced
 * job's words stay in its restricted report.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { receiveTurn } from '../journal/turns.ts';
import type { JobTrigger } from './install.ts';
import { turnsSaved } from './fire.ts';

/** The triggers that start from the journal itself. */
const FROM_JOURNAL: readonly JobTrigger['on'][] = ['turns', 'journal'];

export interface EndedRun {
  readonly run: string;
  readonly template: string;
  readonly mode: 'workspace' | 'personal';
  readonly person: string | null;
  readonly trigger: JobTrigger;
  readonly fence: string | null;
  readonly at: Date;
}

/** Whether an ended run's words go to its person's journal job. */
export const sendsToJournal = (r: EndedRun): boolean => r.mode === 'personal' && !!r.person && !r.fence && !FROM_JOURNAL.includes(r.trigger.on);

/** Sends an ended run's own summary to its person's journal job. Never throws: a journal miss must not hold the pass. */
export async function journalRun(ctx: AppContext, orgId: string, r: EndedRun, summary: string | null, ended: string | null): Promise<void> {
  if (!sendsToJournal(r) || !summary?.trim()) return;
  try {
    const home = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null limit 1", [orgId, r.person]);
    if (!home) return;
    const startedAt = new Date(r.at).toISOString();
    const endedAt = ended && Date.parse(ended) >= Date.parse(startedAt) ? new Date(ended).toISOString() : new Date().toISOString();
    const id = await receiveTurn(ctx.db, orgId, r.person!, home.id, { source: 'job', conversation: r.run, startedAt, endedAt, prompt: `(no person wrote this: the ${r.template} job ran)`, messages: [summary], run: r.run });
    if (!id) return;
    ctx.metrics.journalTurns.add(1, { source: 'job', outcome: 'received' });
    const jobs = await turnsSaved(ctx, orgId, r.person!);
    ctx.log.info('journal.turn.received', { source: 'job', kept: true, jobs, run: r.run, template: r.template });
  } catch (err) {
    ctx.log.error('journal.turn.failed', { source: 'job', run: r.run, error: err });
  }
}
