/** Every setup reader the hub asks (VAN-3179), in the order a person reads their answers. A new kind of setup is one line here. */
import type { SetupReader } from './readers.ts';
import { boardViewsReader } from './board-views.ts';
import { dashboardsReader } from './dashboards.ts';
import { listDefaultsReader } from './list-defaults.ts';
import { rulesReader } from './rules.ts';
import { savedQueriesReader } from './saved-queries.ts';
import { stagesReader } from './stages.ts';

export const SETUP_READERS: readonly SetupReader[] = [stagesReader, rulesReader, boardViewsReader, listDefaultsReader, savedQueriesReader, dashboardsReader];
