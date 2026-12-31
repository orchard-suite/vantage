/**
 * The sites that saved text links to (VANW-7790). A save that names a site
 * the hub keeps nothing new for queues one job, in its own transaction, that
 * fetches the site's icon: at the save, so no site ever learns from the hub
 * that somebody read a link to it.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { HOST } from '../guard/outbound.ts';
import { enqueue } from '../worker/jobs.ts';
import { fetchSiteIcon } from './icons.ts';

/** The most sites one job fetches, so none holds a worker for long. */
const A_JOB = 50;
/** How many sites a job fetches at once. */
const AT_ONCE = 5;

/** SQL: whether the hub has an answer to show for a site: its icon however old, or that it had none in the last week. */
export const KEPT = "(type is not null or fetched_at > now() - interval '7 days')";
/** SQL: whether that answer is new enough not to ask the site again. An older icon shows until the next save that links the site brings a new one. */
const FRESH = "fetched_at > now() - case when type is null then interval '7 days' else interval '90 days' end";

/** Queues the icons of the sites named that the hub keeps nothing new for. It locks no site's row, so no two saves wait on each other. */
export async function askSites(db: Db, orgId: string, sites: readonly string[]): Promise<void> {
  if (!sites.length) return;
  const kept = new Set((await db.query<{ host: string }>(`select host from sprout_site_icons where host = any($1::text[]) and ${FRESH}`, [sites])).map((r) => r.host));
  const left = sites.filter((s) => !kept.has(s));
  for (let i = 0; i < left.length; i += A_JOB) await enqueue(db, { orgId, kind: 'site-icons', payload: { sites: left.slice(i, i + A_JOB) } });
}

/** Asks for one app's logo as a page that shows it is read: one job waits for it, however many read that page. Never in a save's transaction, where two of them would wait on each other. */
export async function askSite(db: Db, orgId: string, host: string): Promise<void> {
  if (await maybe(db, `select 1 from sprout_site_icons where host = $1 and ${FRESH}`, [host])) return;
  await enqueue(db, { orgId, kind: 'site-icons', payload: { sites: [host] }, dedupeKey: `site-icon:${host}` });
}

/** Fetches and keeps the icon of each site with none new by now; a site with none is kept as one with none. */
export async function keepSites(ctx: AppContext, sites: readonly string[]): Promise<void> {
  const kept = new Set((await ctx.db.query<{ host: string }>(`select host from sprout_site_icons where host = any($1::text[]) and ${FRESH}`, [sites])).map((r) => r.host));
  const left = sites.filter((s) => !kept.has(s) && HOST.test(s));
  for (let i = 0; i < left.length; i += AT_ONCE) {
    await Promise.all(
      left.slice(i, i + AT_ONCE).map(async (host) => {
        const icon = await fetchSiteIcon(ctx.fetch, host);
        await ctx.db.query('insert into sprout_site_icons (host, type, bytes) values ($1, $2, $3) on conflict (host) do update set type = excluded.type, bytes = excluded.bytes, fetched_at = now()', [host, icon?.type ?? null, icon?.bytes ?? null]);
      }),
    );
  }
  ctx.log.info('sites.icons', { asked: left.length });
}
