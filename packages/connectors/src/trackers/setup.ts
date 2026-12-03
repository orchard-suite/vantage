/**
 * A tracker's setup as a mirror's connector reads it (VAN-3052): the
 * statuses its project's work moves through and the boards its people look
 * at. The hub makes the statuses the mirror kind's lifecycle and each board
 * a shared view of that kind's board (VAN-3101). With them come the custom
 * fields the mapping reads, by id and name, as boards' filters name them. It keeps the
 * tracker's own names; the hub decides what each becomes.
 */
import { z } from 'zod';

/** The most statuses, boards, and columns of one board a setup carries. */
export const SETUP_STATUSES_MAX = 300;
export const SETUP_BOARDS_MAX = 100;
export const SETUP_COLUMNS_MAX = 60;
export const SETUP_FIELDS_MAX = 2000;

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

export const TrackerSetupSchema = z
  .object({
    statuses: z.array(SetupStatusSchema).max(SETUP_STATUSES_MAX),
    boards: z.array(SetupBoardSchema).max(SETUP_BOARDS_MAX),
    fields: z
      .array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(300) }).strict())
      .max(SETUP_FIELDS_MAX)
      .optional()
      .describe("The custom fields the mapping reads, each by its id and its name on the site, so a mapping that names a field by its id reads a filter that names it by its name"),
  })
  .strict();

export type SetupStatus = z.output<typeof SetupStatusSchema>;
export type SetupBoard = z.output<typeof SetupBoardSchema>;
export type TrackerSetup = z.output<typeof TrackerSetupSchema>;
