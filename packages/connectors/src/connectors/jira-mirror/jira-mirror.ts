/**
 * Mirrors one Jira project into a workspace of its own (VAN-3076). It
 * reads with the import's Jira reader: every issue on its first run, then
 * only the issues Jira changed since the run before, with a few minutes'
 * overlap so a change made while a run read is never missed. Each
 * attachment's bytes go to the hub's file drop once, and the ticket names
 * them by hash; the hub writes the tickets into the mirror's workspace.
 * The connector reports no entities.
 */
import { z } from 'zod';
import type { Batch } from '../../batch.ts';
import type { Connector, ConnectorContext } from '../../connector.ts';
import { jiraReader, JiraSourceSchema, readJiraTickets, type JiraSource } from '../../trackers/jira.ts';
import type { Ticket } from '../../trackers/ticket.ts';

export const JiraMirrorConfigSchema = JiraSourceSchema;
export type JiraMirrorConfig = JiraSource;

/** Minutes each read reaches back past the last one began. */
export const OVERLAP_MINUTES = 5;

const SINCE = 'jira-mirror:since';
const FILES = 'jira-mirror:files';

const Files = z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/));

/** The tickets with each attachment's bytes sent to the hub, by the hashes kept from earlier runs or sent now. */
async function withFiles(ctx: ConnectorContext<JiraMirrorConfig>, tickets: readonly Ticket[]): Promise<Ticket[]> {
  const kept = Files.safeParse(ctx.kept?.get(FILES));
  const sent: Record<string, string> = kept.success ? { ...kept.data } : {};
  const out: Ticket[] = [];
  let failed = 0;
  for (const t of tickets) {
    const attachments: Ticket['attachments'] = [];
    for (const a of t.attachments) {
      let sha = sent[a.id];
      if (!sha && ctx.files) {
        try {
          sha = await ctx.files.put(await jiraReader.download(ctx, a), a.contentType ?? 'application/octet-stream');
          sent[a.id] = sha;
        } catch (err) {
          failed++;
          ctx.log.warn('jira mirror file not sent', { ticket: t.key, attachment: a.id, error: (err as Error).message });
        }
      }
      attachments.push(sha ? { ...a, sha256: sha } : a);
    }
    out.push({ ...t, attachments });
  }
  ctx.kept?.set(FILES, sent);
  if (!ctx.files) ctx.log.warn('jira mirror has no file drop; files wait for a run in a runner', { tickets: tickets.length });
  if (failed) ctx.log.warn('jira mirror files failed', { failed });
  return out;
}

export const jiraMirrorConnector: Connector<JiraMirrorConfig> = {
  id: 'jira-mirror',
  configSchema: JiraMirrorConfigSchema,
  async *discover(ctx) {
    const began = ctx.now();
    const last = ctx.kept?.get(SINCE);
    const since = typeof last === 'string' && !Number.isNaN(Date.parse(last)) ? (began.getTime() - Date.parse(last)) / 60_000 + OVERLAP_MINUTES : undefined;
    const tickets = await withFiles(ctx, await readJiraTickets(ctx, since !== undefined ? { sinceMinutes: since } : {}));
    ctx.kept?.set(SINCE, began.toISOString());
    ctx.log.info('jira mirror read', { project: ctx.config.project, tickets: tickets.length, full: since === undefined });
    // A first read is every ticket the project has; a copy finishes once the hub has written them all (VAN-3078).
    const batch: Batch = { source: 'jira-mirror', observed: began.toISOString(), partial: true, entities: [], relations: [], tickets, ...(since === undefined ? { complete: true } : {}) };
    yield batch;
  },
};
