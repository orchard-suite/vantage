/**
 * The one import verb (VAN-3027), put's many form: a reader names where
 * the work comes from. `markdown` takes a roadmap file's text
 * (`import.ts`); a tracker reader's tickets come in a batch at a time,
 * mapped by the importer's mapping file (`import-tickets.ts`). The hub
 * never reads a tracker itself: a reader runs where its token is and
 * sends the tickets.
 */
import { z } from 'zod';
import { TRACKER_READERS, TicketSchema, maskTickets } from '@vantage/connectors';
import type { ImportAnswer } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { importRoadmap } from './import.ts';
import { importTickets } from './import-tickets.ts';
import { checkMapping, parseMapping } from './import-map.ts';

/** The most tickets one request carries; a bridge sends a big import in batches. */
export const IMPORT_BATCH = 200;

export const ImportBody = z
  .object({
    kind: z.string().min(1).describe('The kind a ticket goes to when the mapping picks no other'),
    reader: z.string().min(1).describe('markdown, or the tracker the tickets came from'),
    text: z.string().max(500_000).optional().describe('For markdown: the roadmap'),
    from: z.string().max(500).optional().describe('Where the tickets came from, in a few words'),
    mapping: z.string().max(200_000).optional().describe('The mapping file, as YAML; left out on a first dry run, which answers what to map, or for a kind on people-work, whose states then land by their words'),
    tickets: z.array(TicketSchema).max(IMPORT_BATCH).optional(),
    known: z.array(z.string().max(200)).max(100_000).optional().describe('Every ticket key the whole import brings'),
    phase: z.enum(['items', 'links']).default('items'),
    dryRun: z.boolean().default(false),
  })
  .strict();

export type ImportRequest = z.output<typeof ImportBody>;

export async function runImport(ctx: AppContext, p: Principal, r: ImportRequest): Promise<{ lines: string[] } | ImportAnswer> {
  if (r.reader === 'markdown') {
    if (r.text === undefined) throw badRequest('a markdown import sends the roadmap as text');
    return { lines: await importRoadmap(ctx, p, r.kind, r.text, r.dryRun) };
  }
  const reader = TRACKER_READERS[r.reader];
  if (!reader) throw badRequest(`no reader ${r.reader}; the readers are markdown, ${Object.keys(TRACKER_READERS).join(', ')}`);
  if (!r.tickets?.length) throw badRequest(`a ${r.reader} import sends its tickets; the Vantage bridge reads the tracker with a token file and sends them`);
  // With no mapping, a run reads the tracker's own fields: a dry run answers every value there is to map, and on a kind on people-work the states, types, priorities, and labels land by their words (VAN-3154).
  const mapping = r.mapping !== undefined ? parseMapping(r.mapping) : checkMapping({ ...reader.fields, states: {} });
  // A ticket's text passes the secret guard before anything reads it (VANW-909).
  const { tickets } = maskTickets(r.tickets);
  return importTickets(ctx, p, { kind: r.kind, from: r.from ?? reader.id, mapping, tickets, known: r.known, phase: r.phase, dryRun: r.dryRun, plain: r.mapping === undefined });
}
