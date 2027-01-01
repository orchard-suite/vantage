/**
 * Mirrors one YouTrack project into a workspace of its own (VAN-3052,
 * VAN-3076). It reads with the import's YouTrack reader: every issue on its
 * first run, then only the issues the project's own stream of changes names
 * since the run before, with a few minutes' overlap so a change made while
 * a run read is never missed. Each attachment's bytes go to the hub's file
 * drop once, and a file that could not be sent is owed: its issue is read
 * again on every later run until it is. Every run also reads the project's
 * setup, its states and boards, and about once a day what the team uses,
 * for the move report; a setup it could not read is a warning, and the hub
 * keeps what it had. An issue's kind goes by the name the hub knows a kind
 * of ticket by in every mirror, Issue Type. The hub may ask for every issue
 * again (`readAll`, `fill`): YouTrack reads an issue whole or not at all,
 * so a label new to the mirror is filled by reading them all once. The
 * connector reports no entities.
 */
import { z } from 'zod';
import { batchWarnings, type Batch } from '../../batch.ts';
import type { Connector, ConnectorContext } from '../../connector.ts';
import { Owed, withFiles, type MirrorFiles } from '../../trackers/mirror-files.ts';
import { withInverses, type Ticket } from '../../trackers/ticket.ts';
import { projectOf, type YtProject } from '../../trackers/youtrack-client.ts';
import { changedSince } from '../../trackers/youtrack-history.ts';
import { readYoutrackSetup, readYoutrackUses } from '../../trackers/youtrack-setup.ts';
import { readYoutrackTickets, readYoutrackTicketsById, youtrackReader, YoutrackSourceSchema } from '../../trackers/youtrack.ts';
import type { TrackerSetup } from '../../trackers/setup.ts';
import type { UsePart } from '../../trackers/uses.ts';

export const YoutrackMirrorConfigSchema = YoutrackSourceSchema.extend({
  readAll: z.boolean().optional().describe('Set by the hub: read every issue this run, not only those changed since the last (VAN-3078)'),
  fill: z.array(z.string().min(1)).max(500).optional().describe("Set by the hub: fields whose labels the mirror's items do not carry yet, which a read of every issue fills"),
});
export type YoutrackMirrorConfig = z.output<typeof YoutrackMirrorConfigSchema>;
type Ctx = ConnectorContext<YoutrackMirrorConfig>;

const OVERLAP_MS = 5 * 60_000;
const USES_MS = 23 * 3_600_000;
const SINCE = 'youtrack-mirror:since';
const USES = 'youtrack-mirror:uses';
const FILES: MirrorFiles<YoutrackMirrorConfig> = { files: 'youtrack-mirror:files', owed: 'youtrack-mirror:owed', says: 'youtrack mirror', download: (ctx, a) => youtrackReader.download(ctx, a) };

const TYPE = 'Issue Type';

/** A ticket as the mirror hands it over: its kind by the hub's name for one, and a picture found inside its text by the ticket's own address once its bytes are sent. */
function handed(t: Ticket): Ticket {
  const { Type: type, ...fields } = t.fields;
  return {
    ...t,
    fields: type ? { [TYPE]: type, ...fields } : fields,
    attachments: t.attachments.map((a) => (a.url.startsWith('data:') ? { ...a, url: t.url } : a)),
    ...(t.history ? { history: t.history.map((h) => ({ ...h, changes: h.changes.map((c) => (c.field === 'Type' ? { ...c, field: TYPE } : c)) })) } : {}),
  };
}

/** The fields the team uses, its kind of ticket by the name its tickets carry. */
const typed = (p: UsePart): UsePart => (p.part === 'fields' ? { ...p, things: p.things.map((f) => (f.name === 'Type' ? { ...f, name: TYPE } : f)) } : p);

const timeOf = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : NaN);

/** The setup, with what the team uses when that is due; what could not be read is a warning. */
async function setupOf(ctx: Ctx, project: YtProject, full: boolean, warned: string[]): Promise<TrackerSetup | undefined> {
  const last = timeOf(ctx.kept?.get(USES));
  const failed = (what: string, err: unknown): void => {
    if (ctx.signal.aborted) throw err;
    ctx.log.warn(`youtrack mirror ${what} not read`, { error: (err as Error).message });
    warned.push(`${what} was not read: ${(err as Error).message}`.slice(0, 400));
  };
  try {
    const parts = await readYoutrackSetup(ctx, project);
    // A run that reads every issue leaves the uses to the next, so a long first copy never waits on it.
    if (full || ctx.now().getTime() - last < USES_MS) return parts.setup;
    try {
      const uses = await readYoutrackUses(ctx, project, parts);
      ctx.kept?.set(USES, uses.read);
      return { ...parts.setup, uses: { ...uses, parts: uses.parts.map(typed) } };
    } catch (err) {
      failed('what the team uses', err);
      return parts.setup;
    }
  } catch (err) {
    failed("the project's setup", err);
    return undefined;
  }
}

export const youtrackMirrorConnector: Connector<YoutrackMirrorConfig> = {
  id: 'youtrack-mirror',
  configSchema: YoutrackMirrorConfigSchema,
  readAll: (config) => ({ ...config, readAll: true }),
  fillFields: (config, fields) => ({ ...config, fill: [...fields] }),
  async *discover(ctx) {
    const began = ctx.now();
    const project = await projectOf(ctx);
    const fill = [...new Set(ctx.config.fill ?? [])].sort();
    const since = timeOf(ctx.kept?.get(SINCE));
    const kept = Owed.safeParse(ctx.kept?.get(FILES.owed));
    const before = kept.success ? kept.data : {};
    const full = Boolean(ctx.config.readAll) || fill.length > 0 || Number.isNaN(since) || !kept.success;
    const read = full
      ? { tickets: await readYoutrackTickets(ctx, project), gone: [] }
      : await readYoutrackTicketsById(ctx, project, [...new Set([...(await changedSince(ctx, project, since - OVERLAP_MS)), ...Object.keys(before)])]);
    if (read.gone.length) ctx.log.warn('youtrack mirror issues gone', { issues: read.gone });
    const gone = new Set(read.gone);
    const unique = [...new Map(read.tickets.map((t) => [t.key, t])).values()];
    const { tickets, owed } = await withFiles(ctx, FILES, full ? unique : withInverses(unique), Object.fromEntries(Object.entries(before).filter(([k]) => !gone.has(k))));
    ctx.kept?.set(SINCE, began.toISOString());
    ctx.kept?.set(FILES.owed, owed);
    const owes = Object.values(owed).reduce((n, ids) => n + ids.length, 0);
    ctx.log.info('youtrack mirror read', { project: project.shortName, tickets: tickets.length, full, owed: owes });
    const warned: string[] = [];
    const setup = await setupOf(ctx, project, full, warned);
    const batch: Batch = {
      source: 'youtrack-mirror',
      observed: began.toISOString(),
      partial: true,
      entities: [],
      relations: [],
      tickets: tickets.map(handed),
      ...(fill.length ? { filled: { fields: fill, tickets: [], done: true } } : {}),
      // Every issue is read by now, in this run or the ones before; once no file is owed, a copy finishes when the hub has written them all (VAN-3078).
      ...(owes === 0 ? { complete: true } : {}),
      ...(full ? { full: true } : {}),
      ...(setup ? { setup } : {}),
      ...(warned.length ? { warnings: batchWarnings(warned) } : {}),
    };
    yield batch;
  },
};
