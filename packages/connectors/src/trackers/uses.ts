/**
 * What a team uses in its tracker, as a mirror's connector reads it for the
 * move report (VAN-3052, VAN-3175): each part of the tracker by its things,
 * with the signs that somebody uses each. It keeps the tracker's own names;
 * the hub says what Vantage does in each one's place. A part the sign-in
 * could not read says why, and the reach that would open it.
 */
import { z } from 'zod';

/** Each part a report lists, in its order. Boards come with the setup itself. */
export const USE_PARTS = ['workflows', 'fields', 'filters', 'sprints', 'automations', 'add-ons', 'request types', 'queues', 'targets', 'approvals'] as const;
export type UsePartName = (typeof USE_PARTS)[number];

/** The most things one part lists. */
export const USE_THINGS_MAX = 500;

/** Where an add-on shows that somebody uses it, and how often: a field of its own that tickets hold, a tile, a step of a workflow, a ticket it changed, or a ticket that names it. */
export const UseSignSchema = z.object({ where: z.enum(['field', 'tile', 'step', 'ticket', 'words']), count: z.number().int().min(1) }).strict();

export const UseThingSchema = z
  .object({
    id: z.string().min(1).max(300),
    name: z.string().min(1).max(300),
    about: z.string().max(500).optional().describe('What it holds, in a few words'),
    query: z.string().max(4000).optional().describe("A filter's query as the tracker writes it (JQL)"),
    count: z.number().int().min(0).optional().describe("For a field, how many of the project's tickets hold it"),
    used: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('The day somebody last used it, where the tracker keeps one'),
    off: z.boolean().optional().describe('Turned off in the tracker'),
    signs: z.array(UseSignSchema).max(10).optional().describe('For an add-on, where it shows that somebody uses it'),
  })
  .strict();

export const UnreadSchema = z.object({ why: z.string().min(1).max(500), reach: z.string().min(1).max(300).describe('What would open it') }).strict();

export const UsePartSchema = z
  .object({
    part: z.enum(USE_PARTS),
    things: z.array(UseThingSchema).max(USE_THINGS_MAX),
    more: z.number().int().min(1).optional().describe('How many more it holds than are listed'),
    unread: UnreadSchema.optional().describe('What of it could not be read; it may stand beside things that were'),
  })
  .strict();

export const TrackerUsesSchema = z.object({ read: z.iso.datetime(), parts: z.array(UsePartSchema).max(USE_PARTS.length) }).strict();

export type UseSign = z.output<typeof UseSignSchema>;
export type UseThing = z.output<typeof UseThingSchema>;
export type Unread = z.output<typeof UnreadSchema>;
export type UsePart = z.output<typeof UsePartSchema>;
export type TrackerUses = z.output<typeof TrackerUsesSchema>;
