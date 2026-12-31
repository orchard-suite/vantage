/** A run's page in the catalog, for a person: the hub's setting says where people open the catalog, and a hub without it links where the run itself does. */
import type { AppContext } from '../context.ts';
import type { RunWork } from '../tracking/run-work.ts';
import { catalogAsk } from './setting.ts';

export function runPage(ctx: Pick<AppContext, 'config'>, run: Pick<RunWork, 'target' | 'url'>): string | undefined {
  const web = catalogAsk(ctx.config)?.web;
  return web ? `${web}/actions/runs/${encodeURIComponent(run.target.slice(run.target.indexOf('#') + 1))}` : run.url;
}
