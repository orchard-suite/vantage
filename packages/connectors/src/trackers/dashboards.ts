/**
 * A tracker's dashboards as a mirror's connector reads them (VAN-3175
 * point 7): each shared dashboard with a tile on the mirror's project, its
 * tiles with the settings a chart or a list needs, and the filter behind
 * each. The hub draws them again as dashboards in the mirror's space.
 */
import { z } from 'zod';

export const SETUP_DASHBOARDS_MAX = 200;
/** The most tiles of one dashboard a setup carries. */
export const DASHBOARD_TILES_MAX = 100;
const FILTERS_MAX = 2000;

/** The settings of a tile the hub draws from; no other setting is read. */
export const TILE_SETTINGS = ['columnNames', 'num', 'numberToShow', 'statType', 'xstattype', 'ystattype', 'includeResolvedIssues'] as const;
export type TileSetting = (typeof TILE_SETTINGS)[number];

const id = z.string().min(1).max(100);
const unread = z.string().max(500);

export const SetupTileSchema = z
  .object({
    id,
    title: z.string().max(300),
    kind: z.string().min(1).max(300).describe("The tile's module as the tracker names it"),
    row: z.number().int().min(0),
    column: z.number().int().min(0),
    filter: id.optional().describe('The id of the filter it shows, one of `filters`'),
    project: id.optional().describe('The id of the project it shows, when it shows a whole project'),
    settings: z.partialRecord(z.enum(TILE_SETTINGS), z.string().max(2000)).optional(),
    unread: unread.optional().describe('Why its settings could not be read, when they could not'),
  })
  .strict();

export const SetupFilterSchema = z
  .object({ id, name: z.string().max(300), jql: z.string().max(10_000).optional(), unread: unread.optional().describe('Why it could not be read, when it could not') })
  .strict();

export const SetupDashboardsSchema = z
  .object({
    project: z.object({ id, name: z.string().max(300) }).strict().describe("The mirror's project, as a tile or a filter may name it in place of its key"),
    list: z
      .array(
        z
          .object({
            id,
            name: z.string().min(1).max(300),
            ownerGone: z.literal(true).optional().describe('Its owner has left the tracker'),
            tiles: z.array(SetupTileSchema).max(DASHBOARD_TILES_MAX),
            more: z.number().int().min(1).optional().describe('How many tiles past the most one carries'),
            unread: unread.optional().describe('Why its tiles could not be read, when they could not'),
          })
          .strict(),
      )
      .max(SETUP_DASHBOARDS_MAX)
      .describe('Each shared dashboard with a tile on the project'),
    filters: z.array(SetupFilterSchema).max(FILTERS_MAX),
    unread: unread.optional().describe('What of the dashboards was not read, and why, when some or all were not'),
  })
  .strict();

export type SetupTile = z.output<typeof SetupTileSchema>;
export type SetupFilter = z.output<typeof SetupFilterSchema>;
export type SetupDashboards = z.output<typeof SetupDashboardsSchema>;
export type SetupDashboard = SetupDashboards['list'][number];
