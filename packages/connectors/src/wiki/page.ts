/**
 * A wiki space as a mirror reads it (VAN-3202): the one shape the hub
 * writes into a space, whatever wiki it came from. A run carries the
 * space's whole tree on every read, so the hub sees moves, renames, and
 * order, and the text of only the pages that changed. A page's Markdown
 * names another page of the space as `wiki:<id>` and one of its own files
 * as `attachment:<id>`; the hub turns each into its own address.
 */
import { z } from 'zod';
import { TicketPersonSchema, TicketValueSchema } from '../trackers/ticket.ts';

/** The most pages one push carries, whatever their bytes. */
export const PAGES_MAX = 2_000;
/** The most nodes a tree carries: a space of more pages than this is read in part. */
export const TREE_MAX = 50_000;

/** A link a page's Markdown makes to another page of its space. */
export const WIKI_LINK = /\]\(wiki:(\d+)\)/g;
/** A link a page's Markdown makes to one of its own files. */
export const ATTACHMENT_LINK = /\]\(attachment:([^)\s]+)\)/g;

/** One node of the space's tree: a page or a folder, where it sits, and in what place among its siblings. */
export const WikiNodeSchema = z
  .object({
    id: z.string().min(1).max(40),
    kind: z.enum(['page', 'folder']),
    title: z.string().max(500).describe('Empty for a page the wiki restricts'),
    parent: z.string().min(1).max(40).optional().describe('The page or folder it sits under; absent at the top of the space'),
    place: z.number().int().optional().describe('Its place among its siblings, as the wiki orders them'),
    version: z.number().int().min(1).optional().describe("A page's version, which moves on every edit"),
    created: z.string().optional().describe('ISO time a page was made'),
    url: z.string().max(2000),
    restricted: z.literal(true).optional().describe('The wiki restricts who views it, itself or by a page above it: the hub carries nothing of it'),
  })
  .strict();

/** One page's text, read because its version moved. */
export const WikiPageSchema = z
  .object({
    id: z.string().min(1).max(40),
    title: z.string().max(500),
    url: z.string().max(2000),
    version: z.number().int().min(1),
    created: z.string().describe('ISO time'),
    updated: z.string().describe('ISO time of its version'),
    author: TicketPersonSchema.optional().describe('Who made the page'),
    editor: TicketPersonSchema.optional().describe('Who wrote this version, at `updated`'),
    body: z.string().describe('Markdown; a link to a page of the space is wiki:<id>, a link to one of its files attachment:<id>'),
    fields: z.record(z.string(), TicketValueSchema).describe('What a template page holds, by heading: each section under a heading, and each row of a two-column table or each column of a one-row table'),
    keys: z.array(z.string().min(1).max(40)).max(500).describe('Every tracker key the page names, such as SHOP-7'),
    attachments: z.array(z.object({ id: z.string().min(1), name: z.string(), url: z.string(), size: z.number().optional(), contentType: z.string().optional(), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional().describe("Set once the mirror's connector sent the file's bytes to the hub") }).strict()).max(500),
  })
  .strict();

export const WikiSchema = z
  .object({
    system: z.literal('confluence'),
    site: z.string().url(),
    space: z.object({ key: z.string().min(1).max(255), name: z.string().max(500), home: z.string().max(40).optional() }).strict(),
    tree: z.array(WikiNodeSchema).max(TREE_MAX).optional().describe("The space's whole tree, read on every run; absent on a push that carries only pages"),
    pages: z.array(WikiPageSchema).max(PAGES_MAX).optional(),
  })
  .strict();

export type WikiNode = z.output<typeof WikiNodeSchema>;
export type WikiPage = z.output<typeof WikiPageSchema>;
export type Wiki = z.output<typeof WikiSchema>;
