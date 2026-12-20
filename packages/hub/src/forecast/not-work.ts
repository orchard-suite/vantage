/**
 * The shipped kinds whose items are not work a lane finishes: a forecast
 * neither measures nor forecasts them. A module of its own with no
 * imports, since many modules read it while they load.
 */
export const NOT_WORK = ['milestone', 'goal', 'risk', 'request', 'proposal', 'insight', 'unknown', 'follow-up', 'order', 'plan'] as const;
