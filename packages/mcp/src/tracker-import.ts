/**
 * The laptop's form of the import verb (VAN-3027). The bridge reads the
 * tracker here, with a token from a file, so a token never passes through
 * the model and the hub never calls the tracker. It sends the tickets to
 * the hub's import in batches: a dry run over all of them first, then,
 * when nothing must still be mapped, the items, their links, and each file
 * an item does not have yet. Tickets the mapping leaves out by their state
 * are dropped from the keys the import brings, so a link to one links back
 * to the ticket. A missing mapping file gets a starter, written from what
 * the dry run could not place. A reader that reads only some fields reads
 * every field the mapping names; with no mapping yet, every custom field,
 * so the starter lists each one that holds a value.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { mappedFields, memoryLogger, TRACKER_READERS, type ConnectorContext, type NamedFields, type Ticket } from '@vantage/connectors';
import { BLOCKING, importText, starterMapping, sumAnswers, type ImportAnswer } from './import-answer.ts';

/** Tickets per request; well under what the hub takes, so a batch of long tickets still fits. */
export const SEND_BATCH = 25;

export interface ImportHub {
  /** PUT /items/import with a JSON body; answers the parsed JSON. */
  importBatch(body: Record<string, unknown>): Promise<unknown>;
  /** POST /items/<item>/files with the bytes. */
  attach(item: string, name: string, contentType: string, body: ReadableStream<Uint8Array>, key: string): Promise<void>;
}

export interface TrackerImportArgs {
  readonly reader: string;
  readonly kind: string;
  readonly source?: Readonly<Record<string, string | undefined>> | undefined;
  readonly tokenFile?: string | undefined;
  readonly mapping?: string | undefined;
  readonly dryRun?: boolean | undefined;
}

export interface TrackerImportOptions {
  readonly fetch?: ConnectorContext['fetch'];
  readonly log?: (line: string) => void;
  /** Tickets per request; SEND_BATCH unless a caller sends smaller ones. */
  readonly batch?: number;
}

/** Reads the tracker and runs the import; answers what the agent is told. */
export async function importFromTracker(hub: ImportHub, args: TrackerImportArgs, opts: TrackerImportOptions = {}): Promise<{ text: string; isError?: true }> {
  const reader = TRACKER_READERS[args.reader];
  if (!reader) return { text: `no reader ${args.reader}; the readers are markdown, ${Object.keys(TRACKER_READERS).join(', ')}`, isError: true };
  if (!args.mapping) return { text: 'give mapping: the path of the mapping file; a dry run writes a starter there when it is missing', isError: true };
  const mappingPath = resolve(args.mapping);
  const mapping = existsSync(mappingPath) ? readFileSync(mappingPath, 'utf8') : undefined;
  let named: readonly string[] | 'custom' = 'custom';
  if (mapping !== undefined) {
    try {
      named = mappedFields((parse(mapping) ?? {}) as NamedFields);
    } catch (err) {
      return { text: `the mapping at ${mappingPath} is not YAML: ${(err as Error).message}`, isError: true };
    }
  }
  const parsed = reader.sourceSchema.safeParse({ ...Object.fromEntries(Object.entries(args.source ?? {}).filter(([, v]) => v !== undefined)), ...(args.tokenFile ? { token: resolve(args.tokenFile) } : {}) });
  if (!parsed.success) return { text: `the source for ${reader.id} does not read: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`, isError: true };
  const ctx: ConnectorContext<unknown> = {
    config: reader.withFields ? reader.withFields(parsed.data, named) : parsed.data,
    // A token reference here is the path of a file that holds it.
    secrets: async (ref) => readFileSync(ref, 'utf8').trim(),
    log: memoryLogger(),
    now: () => new Date(),
    signal: new AbortController().signal,
    fetch: opts.fetch ?? fetch,
  };
  const tickets: Ticket[] = [];
  for await (const t of reader.read(ctx)) tickets.push(t);
  if (!tickets.length) return { text: `${reader.describe(parsed.data)} has no tickets this token can read`, isError: true };
  opts.log?.(`vantage: read ${tickets.length} tickets from ${reader.describe(parsed.data)}`);
  const from = reader.describe(parsed.data);
  let known = tickets.map((t) => t.key);
  const batches: Ticket[][] = [];
  const size = opts.batch ?? SEND_BATCH;
  for (let i = 0; i < tickets.length; i += size) batches.push(tickets.slice(i, i + size));
  const pass = async (phase: 'items' | 'links', dryRun: boolean): Promise<ImportAnswer> => {
    const answers: ImportAnswer[] = [];
    for (const b of batches) answers.push((await hub.importBatch({ kind: args.kind, reader: reader.id, from, ...(mapping !== undefined ? { mapping } : {}), tickets: b, known, phase, dryRun })) as ImportAnswer);
    return sumAnswers(answers);
  };
  let dry = await pass('items', true);
  if (dry.leftOut.length) {
    // Each batch knows only its own tickets left out; counted again without them, every link to one is a link back to its ticket.
    const out = new Set(dry.leftOut);
    known = known.filter((k) => !out.has(k));
    dry = await pass('items', true);
  }
  if (mapping === undefined) {
    writeFileSync(mappingPath, starterMapping(reader.fields, dry.kind ?? args.kind.toUpperCase(), dry.unmapped, dry.kindStates, undefined, dry.resolved));
    return { text: `${importText(dry, { from, mapping: mappingPath })}\n\nwrote a starter mapping to ${mappingPath}: fill in every "", check every ~ (it leaves out a state's closed tickets), then dry-run again` };
  }
  if (args.dryRun !== false) return { text: importText(dry, { from, mapping: mappingPath }) };
  if (Object.keys(dry.unmapped).some(BLOCKING)) return { text: `nothing was written.\n${importText(dry, { from, mapping: mappingPath })}`, isError: true };
  const made = await pass('items', false);
  const linked = await pass('links', false);
  let sent = 0;
  const failed: string[] = [];
  const byTicket = new Map(made.items.map((i) => [i.ticket, i]));
  for (const t of tickets) {
    const item = byTicket.get(t.key);
    if (!item) continue;
    for (const a of t.attachments) {
      if (item.files.includes(a.name)) continue;
      try {
        await hub.attach(item.item, a.name, a.contentType ?? 'application/octet-stream', await reader.download(ctx, a), `import:${item.item}:${a.id}`);
        sent++;
      } catch (err) {
        failed.push(`${t.key} ${a.name}: ${(err as Error).message}`);
      }
    }
  }
  const text = importText({ ...made, linked: linked.linked, unmapped: { ...made.unmapped, ...linked.unmapped } }, { from, files: sent });
  return failed.length ? { text: `${text}\n\nfiles not sent (run it again to send them):\n${failed.slice(0, 20).join('\n')}`, isError: true } : { text };
}
