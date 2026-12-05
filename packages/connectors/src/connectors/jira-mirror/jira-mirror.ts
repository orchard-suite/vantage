/**
 * Mirrors one Jira project into a workspace of its own (VAN-3076). It
 * reads with the import's Jira reader: every issue on its first run, then
 * only the issues Jira changed since the run before, with a few minutes'
 * overlap so a change made while a run read is never missed. Each
 * attachment's bytes go to the hub's file drop once, and the ticket names
 * them by hash; the hub writes the tickets into the mirror's workspace.
 * A file that could not be sent is owed: the connector keeps it by ticket
 * and reads that ticket again on every later run, changed or not, until
 * the file is sent or Jira says it is gone; a ticket the run's search
 * already read is not read again, and the rest are read a hundred at a
 * time. A run that fails partway keeps each file it sent and each file
 * still owed (`hold`), but not the time it read from, so the next run
 * reads the same tickets again and sends only what is missing. When the hub asks
 * (`readAll`, for a copy whose push failed for good), a run reads every
 * ticket again and says so (`full`). The hub also hands it every field
 * its mapping names (`readFields`): the run resolves the custom ones to
 * Jira's ids once and asks its searches and bulk reads for them, and a
 * name the site does not have is a warning on the run, never a failure.
 * Every run also reads the project's setup, its statuses and boards, for
 * the hub to keep the mirror's lifecycle and board views as Jira has them
 * (VAN-3052); a setup it could not read is a warning, and the hub keeps
 * what it had. When the tracker's change events named tickets, the hub
 * hands their keys over (`keys`): the run reads each of them again by key.
 * Between the hub's nets (`keysOnly`) it reads only those, keeps its mark
 * of when it last read what changed, and skips the setup; the next net
 * reads everything changed since that mark. The connector reports no
 * entities.
 */
import { z } from 'zod';
import { batchWarnings, type Batch } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { mediaType } from '../../media-type.ts';
import { jiraExtraFields, jiraReader, JiraSourceSchema, readJiraTickets, readJiraTicketsByKey } from '../../trackers/jira.ts';
import type { Ticket } from '../../trackers/ticket.ts';
import { readJiraSetup } from '../../trackers/jira-setup.ts';
import type { TrackerSetup } from '../../trackers/setup.ts';

export const JiraMirrorConfigSchema = JiraSourceSchema.extend({
  readAll: z.boolean().optional().describe('Set by the hub: read every ticket this run, not only those changed since the last (VAN-3078)'),
  keys: z.array(z.string().min(1)).max(1000).optional().describe("Set by the hub: tickets the tracker's change events named, read again by key"),
  keysOnly: z.boolean().optional().describe('Set by the hub: read only the named tickets this run; the net is not due'),
});
export type JiraMirrorConfig = z.output<typeof JiraMirrorConfigSchema>;

/** Minutes each read reaches back past the last one began. */
export const OVERLAP_MINUTES = 5;

const SINCE = 'jira-mirror:since';
const FILES = 'jira-mirror:files';
const OWED = 'jira-mirror:owed';

const Files = z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/));
/** The attachment ids not yet sent, by their ticket's key. */
const Owed = z.record(z.string(), z.array(z.string()).min(1));
type Owed = z.output<typeof Owed>;

/**
 * The tickets with each attachment's bytes sent to the hub, by the hashes
 * kept from earlier runs or sent now, and the files still owed. Each file
 * sent, and each still owed with those owed before, is held as it happens,
 * so a run stopped here keeps them.
 */
async function withFiles(ctx: ConnectorContext<JiraMirrorConfig>, tickets: readonly Ticket[], before: Owed): Promise<{ tickets: Ticket[]; owed: Owed }> {
  const kept = Files.safeParse(ctx.kept?.get(FILES));
  const sent: Record<string, string> = kept.success ? { ...kept.data } : {};
  const owed: Owed = {};
  const owe = (key: string, id: string): void => {
    (owed[key] ??= []).push(id);
    ctx.kept?.hold(OWED, { ...before, ...owed });
  };
  const out: Ticket[] = [];
  let failed = 0;
  for (const t of tickets) {
    const attachments: Ticket['attachments'] = [];
    for (const a of t.attachments) {
      let sha = sent[a.id];
      if (!sha && !ctx.files) owe(t.key, a.id);
      else if (!sha && ctx.files) {
        try {
          sha = await ctx.files.put(await jiraReader.download(ctx, a), mediaType(a.contentType));
          sent[a.id] = sha;
          ctx.kept?.hold(FILES, sent);
        } catch (err) {
          if (ctx.signal.aborted) throw err;
          if (err instanceof HttpError && err.status === 404) {
            ctx.log.warn('jira mirror file gone', { ticket: t.key, attachment: a.id });
          } else {
            failed++;
            owe(t.key, a.id);
            ctx.log.warn('jira mirror file not sent', { ticket: t.key, attachment: a.id, error: (err as Error).message });
          }
        }
      }
      attachments.push(sha ? { ...a, sha256: sha } : a);
    }
    out.push({ ...t, attachments });
  }
  ctx.kept?.set(FILES, sent);
  if (!ctx.files) ctx.log.warn('jira mirror has no file drop; files wait for a run in a runner', { tickets: tickets.length });
  if (failed) ctx.log.warn('jira mirror files failed', { failed });
  return { tickets: out, owed };
}

/**
 * A run between nets: the tickets the tracker's events named, and those that
 * owe a file, read again by key. The mark of what changed stays where it was.
 */
async function namedRead(ctx: ConnectorContext<JiraMirrorConfig>): Promise<Batch> {
  const began = ctx.now();
  const before = Owed.safeParse(ctx.kept?.get(OWED));
  const owedBefore = before.success ? before.data : {};
  const extra = await jiraExtraFields(ctx);
  const named = await readJiraTicketsByKey(ctx, [...new Set([...(ctx.config.keys ?? []), ...Object.keys(owedBefore)])], extra);
  if (named.gone.length) ctx.log.warn('jira mirror named tickets gone', { tickets: named.gone });
  const gone = new Set(named.gone);
  const { tickets, owed } = await withFiles(ctx, named.tickets, Object.fromEntries(Object.entries(owedBefore).filter(([k]) => !gone.has(k))));
  ctx.kept?.set(OWED, owed);
  // The mark stays as the last net left it, so the next net reads every change since.
  const mark = ctx.kept?.get(SINCE);
  if (mark !== undefined) ctx.kept?.set(SINCE, mark);
  ctx.log.info('jira mirror read named', { project: ctx.config.project, named: ctx.config.keys?.length ?? 0, tickets: tickets.length, gone: named.gone.length });
  return { source: 'jira-mirror', observed: began.toISOString(), partial: true, entities: [], relations: [], tickets, ...(extra.missing.length ? { warnings: batchWarnings(extra.missing.map((m) => `the mapping names Jira field ${m}`)) } : {}) };
}

export const jiraMirrorConnector: Connector<JiraMirrorConfig> = {
  id: 'jira-mirror',
  configSchema: JiraMirrorConfigSchema,
  readAll: (config) => ({ ...config, readAll: true }),
  readKeys: (config, keys, net) => (keys.length || !net ? { ...config, keys: [...keys], ...(net ? {} : { keysOnly: true }) } : config),
  readFields: (config, fields) => ({ ...config, fields: config.fields === 'custom' ? 'custom' : [...new Set([...(config.fields ?? []), ...fields])] }),
  async *discover(ctx) {
    if (ctx.config.keysOnly && !ctx.config.readAll) {
      yield await namedRead(ctx);
      return;
    }
    const began = ctx.now();
    const last = ctx.kept?.get(SINCE);
    const before = Owed.safeParse(ctx.kept?.get(OWED));
    // State kept before files were owed may have lost one for good: without an owed list, read every ticket once more to find it.
    const since = !ctx.config.readAll && before.success && typeof last === 'string' && !Number.isNaN(Date.parse(last)) ? (began.getTime() - Date.parse(last)) / 60_000 + OVERLAP_MINUTES : undefined;
    const owedBefore = before.success ? before.data : {};
    const extra = await jiraExtraFields(ctx);
    const changed = await readJiraTickets(ctx, { extra, ...(since !== undefined ? { sinceMinutes: since } : {}) });
    // A ticket that owes a file is read again whether or not Jira changed it; one the search just read, or a full read, holds it already.
    const read = new Set(changed.map((t) => t.key));
    const again = since === undefined ? { tickets: [], gone: [] } : await readJiraTicketsByKey(ctx, [...new Set([...Object.keys(owedBefore), ...(ctx.config.keys ?? [])])].filter((k) => !read.has(k)), extra);
    if (again.gone.length) ctx.log.warn('jira mirror owed files gone with their tickets', { tickets: again.gone });
    const gone = new Set(again.gone);
    const { tickets, owed } = await withFiles(ctx, [...again.tickets, ...changed], Object.fromEntries(Object.entries(owedBefore).filter(([k]) => !gone.has(k))));
    ctx.kept?.set(SINCE, began.toISOString());
    ctx.kept?.set(OWED, owed);
    const owes = Object.values(owed).reduce((n, ids) => n + ids.length, 0);
    ctx.log.info('jira mirror read', { project: ctx.config.project, tickets: tickets.length, full: since === undefined, retried: again.tickets.length, owed: owes });
    const warned: string[] = [];
    const setup = await readJiraSetup(ctx, extra).catch((err: unknown): TrackerSetup | undefined => {
      if (ctx.signal.aborted) throw err;
      ctx.log.warn('jira mirror setup not read', { error: (err as Error).message });
      warned.push(`the project's statuses and boards were not read: ${(err as Error).message}`.slice(0, 400));
      return undefined;
    });
    // Every ticket is read by now, in this run or the ones before; once no file is owed either, a copy finishes when the hub has written them all (VAN-3078).
    const batch: Batch = { source: 'jira-mirror', observed: began.toISOString(), partial: true, entities: [], relations: [], tickets, ...(owes === 0 ? { complete: true } : {}), ...(since === undefined ? { full: true } : {}), ...(setup ? { setup } : {}), ...(extra.missing.length || warned.length ? { warnings: batchWarnings([...extra.missing.map((m) => `the mapping names Jira field ${m}`), ...warned]) } : {}) };
    yield batch;
  },
};
