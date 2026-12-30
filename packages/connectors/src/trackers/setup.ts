/**
 * A tracker's setup as a mirror's connector reads it (VAN-3052): the
 * statuses its project's work moves through and the boards its people look
 * at. The hub makes the statuses the mirror kind's lifecycle and each board
 * a shared view of that kind's board (VAN-3101), and each version a
 * milestone (VAN-3071), and each shared dashboard a dashboard of the
 * mirror's space (`dashboards.ts`). With them come the custom
 * fields the mapping reads, by id and name, as boards' filters name them. It keeps the
 * tracker's own names; the hub decides what each becomes.
 */
import { z } from 'zod';
import { SetupDashboardsSchema } from './dashboards.ts';

/** The most statuses, boards, and columns of one board a setup carries. */
export const SETUP_STATUSES_MAX = 300;
export const SETUP_BOARDS_MAX = 100;
export const SETUP_COLUMNS_MAX = 60;
export const SETUP_FIELDS_MAX = 2000;
export const SETUP_VERSIONS_MAX = 5000;
/** The longest a version's description may be; a longer one is cut where it is read. */
export const VERSION_DESCRIPTION_MAX = 20_000;

export const SetupStatusSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    class: z.enum(['not-started', 'in-progress', 'done']).describe("Where the tracker files it: to do, in progress, or done"),
    types: z.array(z.string().min(1).max(200)).max(200).describe('The ticket types whose workflow holds it'),
  })
  .strict();

export const SetupBoardSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    type: z.string().max(50).describe('scrum, kanban, or simple, as the tracker says'),
    columns: z
      .array(
        z
          .object({
            name: z.string().min(1).max(200),
            statuses: z.array(z.string().min(1).max(100)).max(SETUP_STATUSES_MAX).describe('The ids of the statuses it holds, in the order the tracker lists them'),
            max: z.number().int().min(1).max(10000).optional().describe('The most work it holds'),
          })
          .strict(),
      )
      .max(SETUP_COLUMNS_MAX),
    filter: z.string().max(4000).optional().describe("The board's filter as the tracker writes it (JQL)"),
    unread: z.string().max(500).optional().describe('Why its filter could not be read, when it could not'),
  })
  .strict();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const SetupVersionSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(300),
    description: z.string().max(VERSION_DESCRIPTION_MAX).optional(),
    start: day.optional().describe('The day work on it starts'),
    date: day.optional().describe('The day it is due, or the day it was released'),
    released: z.boolean(),
    archived: z.boolean(),
  })
  .strict();

export const TrackerSetupSchema = z
  .object({
    statuses: z.array(SetupStatusSchema).max(SETUP_STATUSES_MAX),
    boards: z.array(SetupBoardSchema).max(SETUP_BOARDS_MAX),
    fields: z
      .array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(300), several: z.literal(true).optional().describe('One ticket holds several of its values') }).strict())
      .max(SETUP_FIELDS_MAX)
      .optional()
      .describe("The custom fields the mapping reads, each by its id and its name on the site, so a mapping that names a field by its id reads a filter that names it by its name"),
    versions: z
      .object({
        list: z.array(SetupVersionSchema).max(SETUP_VERSIONS_MAX),
        unread: z.string().max(500).optional().describe('What of them was not read, and why, when some or all were not'),
      })
      .strict()
      .optional()
      .describe("The project's versions, each a milestone in the mirror's space"),
    dashboards: SetupDashboardsSchema.optional().describe("The tracker's shared dashboards with a tile on the project, each a dashboard in the mirror's space"),
  })
  .strict();

export type SetupStatus = z.output<typeof SetupStatusSchema>;
export type SetupBoard = z.output<typeof SetupBoardSchema>;
export type SetupVersion = z.output<typeof SetupVersionSchema>;
export type TrackerSetup = z.output<typeof TrackerSetupSchema>;
