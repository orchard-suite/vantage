/**
 * A run in the catalog, named by the address of its page there: what a
 * person stands on when they ask Sprout about it. The catalog is asked as
 * them, and one it does not show them is no run at all.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readerFor } from '../widgets/panel/orrery.ts';
import { catalogAsk } from './setting.ts';

const PAGE = /^\/actions\/runs\/([A-Za-z0-9_-]{1,100})\/?$/;

const RunSchema = z.object({ id: z.string(), action: z.string(), actionTitle: z.string().nullish(), entityTitle: z.string().nullish() }).loose();

export interface CatalogRun {
  readonly id: string;
  /** The action it runs, and what it runs on. */
  readonly title: string;
  readonly href: string;
}

/** The run whose page an address is, as the person may see it; none for any other address. */
export async function runAtPage(ctx: AppContext, p: Principal, address: string): Promise<CatalogRun | undefined> {
  const web = catalogAsk(ctx.config)?.web;
  if (!web || !URL.canParse(address)) return undefined;
  const at = new URL(address);
  const id = at.origin === new URL(web).origin ? PAGE.exec(at.pathname)?.[1] : undefined;
  const r = id === undefined ? undefined : await readerFor(ctx, p);
  if (id === undefined || !r) return undefined;
  const run = RunSchema.parse(await r.call('GET', `/v1/action-runs/${encodeURIComponent(id)}`));
  const action = run.actionTitle || run.action.replaceAll('_', ' ');
  return { id: run.id, title: run.entityTitle ? `${action}: ${run.entityTitle}` : action, href: `${at.origin}/actions/runs/${encodeURIComponent(run.id)}` };
}
