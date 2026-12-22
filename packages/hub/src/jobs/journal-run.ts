/**
 * A personal job's run that ended joins its person's waiting turns
 * (JNL-5003): no job writes a journal day, so what a run said it found
 * reaches the journal through the journal job, like a turn a person
 * started. A run that delivered something sends nothing: its delivery is
 * shown in the day, never written into it (VAN-5071). Its words are what its agent said in the run's conversation,
 * or the runtime's summary where the run kept no conversation. A job that
 * starts from the journal (its turns or its saved day) sends nothing, so
 * the journal never feeds itself, and a fenced job's words stay in its
 * restricted report.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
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

/** What the run's agent said in its conversation, one string per part, in order. */
async function saidInRun(db: Db, orgId: string, run: string): Promise<string[]> {
  const rows = await db.query<{ text: string }>(
    `select string_agg(e.body->>'delta', '' order by e.seq) as text
       from sprout_events e join sprout_conversation_rows c on c.id = e.conversation_id
      where c.org_id = $1 and c.job_run = $2 and e.body->>'kind' = 'text'
      group by e.body->>'turn', e.body->>'block' order by min(e.seq)`,
    [orgId, run],
  );
  return rows.map((r) => r.text.trim()).filter((t) => t !== '');
}

/** Sends an ended run's own words to its person's journal job. Never throws: a journal miss must not hold the pass. */
export async function journalRun(ctx: AppContext, orgId: string, r: EndedRun, summary: string | null, ended: string | null): Promise<void> {
  const log = ctx.log.child({ task: 'journal.run', run: r.run, template: r.template });
  if (r.mode !== 'personal' || !r.person) return;
  if (!sendsToJournal(r)) {
    log.info('journal.run.skipped', { why: r.fence ? 'fenced' : 'starts from the journal' });
    return;
  }
  try {
    const said = await saidInRun(ctx.db, orgId, r.run);
    const messages = said.length ? said : summary?.trim() ? [summary.trim()] : [];
    if (!messages.length) {
      log.info('journal.run.skipped', { why: 'the run said nothing' });
      return;
    }
    const home = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null limit 1", [orgId, r.person]);
    if (!home) {
      log.info('journal.run.skipped', { why: 'its person has no personal space' });
      return;
    }
    const startedAt = new Date(r.at).toISOString();
    const endedAt = ended && Date.parse(ended) >= Date.parse(startedAt) ? new Date(ended).toISOString() : new Date().toISOString();
    const id = await receiveTurn(ctx.db, orgId, r.person!, home.id, { source: 'job', conversation: r.run, startedAt, endedAt, prompt: `(no person wrote this: the ${r.template} job ran)`, messages, run: r.run });
    if (!id) return;
    ctx.metrics.journalTurns.add(1, { source: 'job', outcome: 'received' });
    const jobs = await turnsSaved(ctx, orgId, r.person!);
    ctx.log.info('journal.turn.received', { source: 'job', kept: true, jobs, run: r.run, template: r.template });
  } catch (err) {
    ctx.log.error('journal.turn.failed', { source: 'job', run: r.run, error: err });
  }
}
