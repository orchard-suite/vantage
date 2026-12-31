/**
 * A ticket as every tracker reader hands it to an import (VAN-3027): the
 * one shape the hub maps into items, whatever tracker it came from. A
 * reader is a plugin, one file per tracker, that reads a tracker's API with
 * a token and yields tickets; it never writes to the tracker. Its fields
 * keep the tracker's own names and values, and the importer's mapping file
 * says what each one becomes.
 */
import { z } from 'zod';
import type { ConnectorContext } from '../connector.ts';

/** What an import's dry run counts, among what it could not place, for each person its real run makes a pending person (VAN-3090). */
export const PENDING_PEOPLE = 'people (pending until they sign in)';

/** The most field changes one history entry keeps. */
export const HISTORY_CHANGES_MAX = 50;
/** The longest value a history change copies; a longer one, or one of several lines, is named by its field alone. */
export const HISTORY_VALUE_MAX = 160;

/** A history value as a ticket keeps it: one short line, or left out. A tracker may send a number, which reads as its digits, or something else, which is left out. */
export const historyValue = (v: unknown): string | undefined => {
  const t = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : undefined;
  return t && t.length <= HISTORY_VALUE_MAX && !t.includes('\n') ? t : undefined;
};

/** A person as a tracker names them; `system` marks an account the tracker uses for its own changes. */
export const TicketPersonSchema = z
  .object({
    login: z.string().optional(),
    email: z.string().optional(),
    name: z.string().optional(),
    system: z.literal(true).optional(),
  })
  .strict();

/**
 * A component's name as a field's value. A field lists its values between
 * commas and a query quotes one, so a name that holds either is written
 * without it, the same wherever the name is read.
 */
export const componentValue = (name: string): string => name.replaceAll('"', '').replace(/\s*,\s*/g, ' / ').trim();

/** A field's value, typed by what the tracker says it is. */
export const TicketValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('choice'), values: z.array(z.string()) }).strict(),
  z.object({ type: z.literal('people'), people: z.array(TicketPersonSchema) }).strict(),
  z.object({ type: z.literal('period'), minutes: z.number() }).strict(),
  z.object({ type: z.literal('date'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict(),
  z.object({ type: z.literal('number'), value: z.number() }).strict(),
  z.object({ type: z.literal('text'), value: z.string() }).strict(),
]);

/**
 * How a ticket links to another, read from this ticket's side: it depends
 * on the other, is required for it, is a subtask of it, is its parent,
 * duplicates it, is duplicated by it, or relates to it.
 */
export const TICKET_LINKS = ['depends-on', 'required-for', 'subtask-of', 'parent-for', 'duplicates', 'duplicated-by', 'relates'] as const;
export type TicketLinkType = (typeof TICKET_LINKS)[number];

export const TicketSchema = z
  .object({
    key: z.string().min(1).max(200).describe('The key people know it by: SHOP-12, or acme/shop#12'),
    url: z.string().describe('Where the tracker shows it'),
    title: z.string(),
    body: z.string().describe('Markdown'),
    created: z.string().describe('ISO time'),
    updated: z.string().optional(),
    resolved: z.string().optional().describe('ISO time it was closed, when it is'),
    reporter: TicketPersonSchema.optional(),
    followers: z.array(TicketPersonSchema).optional().describe('Who else follows it: the people copied on its mail, or its watchers; left out when the tracker names none'),
    fields: z.record(z.string(), TicketValueSchema),
    links: z.array(z.object({ type: z.enum(TICKET_LINKS), key: z.string().min(1) }).strict()),
    versions: z
      .object({ fixes: z.array(z.string().min(1)).optional(), affects: z.array(z.string().min(1)).optional() })
      .strict()
      .optional()
      .describe('The versions it is to ship in and the ones it was found in, each by its id in the tracker, which a rename leaves as it is'),
    comments: z.array(z.object({ id: z.string(), author: TicketPersonSchema.optional(), at: z.string(), edited: z.string().optional().describe('ISO time its words last changed, where the tracker says; its new words then take the place of the old ones'), text: z.string(), audience: z.enum(['team', 'public']).optional().describe('Who may read it, as the tracker says: public is whoever opened the ticket too, team is the people who work it; left out when the tracker does not say, and never guessed (VAN-3155)') }).strict()),
    attachments: z.array(z.object({ id: z.string(), name: z.string(), url: z.string(), size: z.number().optional(), contentType: z.string().optional(), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional().describe("Set when a mirror's connector already sent the file's bytes to the hub (VAN-3076)") }).strict()),
    formerKeys: z.array(z.string()).optional().describe('Keys it had before it moved from another project'),
    history: z
      .array(
        z
          .object({
            id: z.string().min(1),
            by: TicketPersonSchema.optional(),
            at: z.string(),
            changes: z.array(z.object({ field: z.string().min(1), from: z.string().optional(), to: z.string().optional() }).strict()).max(HISTORY_CHANGES_MAX),
          })
          .strict(),
      )
      .optional()
      .describe("Who changed what and when, from the tracker's change log, oldest first (VAN-3090); a reader that cannot read it leaves it out"),
    desk: z
      .object({
        type: z.string().min(1).optional().describe('Its request type'),
        caller: TicketPersonSchema.optional().describe('Whom staff filed it for, where a field of the ticket says so'),
        approvers: z.array(TicketPersonSchema).optional().describe('Whose approval it waits on, or last took'),
      })
      .strict()
      .optional()
      .describe('What a service desk says of its ticket (VAN-3155); absent for a ticket of a project that is none'),
  })
  .strict();

/** One ticket's values of a few fields alone, read to fill a label its items do not carry yet: no title, state, or history. */
export const FilledTicketSchema = z
  .object({
    key: z.string().min(1).max(200),
    fields: z.record(z.string(), TicketValueSchema),
  })
  .strict();

export type TicketPerson = z.output<typeof TicketPersonSchema>;
export type FilledTicket = z.output<typeof FilledTicketSchema>;
export type TicketValue = z.output<typeof TicketValueSchema>;
export type TicketLink = Ticket['links'][number];
export type TicketAttachment = Ticket['attachments'][number];
export type TicketHistory = NonNullable<Ticket['history']>[number];
export type Ticket = z.output<typeof TicketSchema>;

/**
 * A tracker reader. Its source names the tracker, the project, and the
 * token as a secret reference; on a laptop the reference is the path of a
 * file that holds the token, so a token never passes through a model.
 */
export interface TrackerReader<S = unknown> {
  readonly id: string;
  readonly sourceSchema: z.ZodType<S>;
  /** The fields its tickets say where they stand, what kind of work they are, and who works them in; a starter mapping names them. */
  readonly fields: { readonly state: string; readonly type?: string; readonly owner?: string };
  /** Where the tracker and project are, in a few words for a person. */
  describe(source: S): string;
  /**
   * The source asked to read these fields too, for a tracker that reads only
   * some of its fields by itself: the ones a mapping names, or `custom` for
   * every custom field, so a starter mapping can list those that hold values.
   */
  withFields?(source: S, fields: readonly string[] | 'custom'): S;
  /** Every ticket of the project, with its comments, links, and attachments. */
  read(ctx: ConnectorContext<S>): AsyncIterable<Ticket>;
  /** One attachment's bytes as a stream, signed as the read was, so a large file is never held whole. */
  download(ctx: ConnectorContext<S>, attachment: TicketAttachment): Promise<ReadableStream<Uint8Array>>;
}

/** The ISO time of a Unix time in milliseconds, or of a time string. */
export function isoOf(v: number | string): string {
  return new Date(v).toISOString();
}

/** The link each link implies on the other ticket, so a reader that learns a link from one side can give both. */
export const INVERSE: Readonly<Record<TicketLinkType, TicketLinkType>> = {
  'depends-on': 'required-for',
  'required-for': 'depends-on',
  'subtask-of': 'parent-for',
  'parent-for': 'subtask-of',
  duplicates: 'duplicated-by',
  'duplicated-by': 'duplicates',
  relates: 'relates',
};

/** Adds each link's inverse to the ticket it names, when that ticket was read too and lacks it. */
export function withInverses(tickets: readonly Ticket[]): Ticket[] {
  const byKey = new Map(tickets.map((t) => [t.key, { ...t, links: [...t.links] }]));
  for (const t of tickets) {
    for (const l of t.links) {
      const other = byKey.get(l.key);
      if (other && !other.links.some((x) => x.key === t.key && x.type === INVERSE[l.type])) other.links.push({ type: INVERSE[l.type], key: t.key });
    }
  }
  return [...byKey.values()];
}

/** A link type from the words a tracker uses for it, or undefined when they say nothing this shape knows. */
export function linkTypeOf(words: string): TicketLinkType | undefined {
  const w = words.trim().toLowerCase();
  if (/^(depends on|is blocked by|blocked by)$/.test(w)) return 'depends-on';
  if (/^(is required for|blocks)$/.test(w)) return 'required-for';
  if (/^(subtask of|is subtask of|is child of|child of)$/.test(w)) return 'subtask-of';
  if (/^(parent for|is parent of|parent of)$/.test(w)) return 'parent-for';
  if (w === 'duplicates') return 'duplicates';
  if (w === 'is duplicated by') return 'duplicated-by';
  if (/^relates? to$/.test(w)) return 'relates';
  return undefined;
}

/** What a mapping names fields with: the one that picks the kind, the state, the owner, the holder, the asker, every field it maps to a label or a scope, and every field it keeps as a contact detail. */
export interface NamedFields {
  readonly type?: string | undefined;
  readonly state?: string | undefined;
  readonly owner?: string | undefined;
  readonly holder?: string | undefined;
  readonly asker?: string | null | undefined;
  readonly contacts?: Readonly<Record<string, boolean>> | undefined;
  readonly labels?: Readonly<Record<string, unknown>> | undefined;
}

/** Every tracker field a mapping places, once each, so a reader that reads only some fields reads these too; a label field mapped to ~ is left out, so it is not read. */
export function mappedFields(m: NamedFields): string[] {
  const labels = Object.entries(m.labels ?? {}).flatMap(([field, map]) => (map === null || map === undefined ? [] : [field]));
  return [...new Set([m.type, m.state, m.owner, m.holder, m.asker, ...labels, ...Object.entries(m.contacts ?? {}).flatMap(([field, kept]) => (kept ? [field] : []))].filter((x): x is string => typeof x === 'string' && x.length > 0))];
}
