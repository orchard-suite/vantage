/**
 * A space's unused setup (VAN-3179 point 8): what every reader says nobody
 * used over a window the space reads, 90 days unless it asks for another.
 * The space's settings show it, an agent reads it at `<space>#unused`, and
 * the unused-setup insight is raised from it for the program's agent to
 * propose the clean-up to the space's leads.
 */
import type { Db } from '../db/db.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { UNUSED_PART } from '../text/address.ts';
import { SETUP_READERS } from './registry.ts';
import type { SetupSpace, Unused } from './readers.ts';

/** The window a space reads when it names none, in days. */
export const UNUSED_DAYS = 90;
/** The longest window a space may read, in days. */
export const UNUSED_DAYS_MAX = 730;

/** A window in days a reader asked for, held to what the hub reads. */
export const windowOf = (asked: number | undefined): number => (asked && Number.isFinite(asked) ? Math.min(UNUSED_DAYS_MAX, Math.max(1, Math.round(asked))) : UNUSED_DAYS);

export interface UnusedSetup {
  readonly days: number;
  readonly since: Date;
  readonly lines: readonly Unused[];
}

export async function unusedSetup(db: Db, orgId: string, space: SetupSpace, days: number = UNUSED_DAYS, now: Date = new Date()): Promise<UnusedSetup> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const lines: Unused[] = [];
  for (const r of SETUP_READERS) if (r.unused) lines.push(...(await r.unused(db, orgId, space, since)));
  return { days, since, lines };
}

/** One piece as a line of text: what it is, its name, when it was last used, and where it opens. */
export function unusedLine(u: Unused): string {
  return `${u.what}  ${u.name}${u.last ? `  last used ${u.last}` : '  never used'}  ${u.href}`;
}

/** The text an agent reads at `<space>#unused`. */
export function unusedText(slug: string, u: UnusedSetup): string {
  if (!u.lines.length) return `${slug}: every stage, rule, board view, shared saved query, and shared dashboard was used in the last ${u.days} days`;
  return [
    `${slug}: ${u.lines.length} piece${u.lines.length === 1 ? '' : 's'} of setup nobody used in the last ${u.days} days (${slug}#unused:<days> reads another window)`,
    ...u.lines.map((l) => `  ${unusedLine(l)}`),
    `A space's leads take these away; propose the clean-up to them on the unused-setup insight (guide#unused-setup).`,
  ].join('\n');
}

/** A space's unused setup at `<space>#unused` or `#unused:<days>`, for anyone who may read the space. */
export async function workspaceUnused(ctx: AppContext, p: Principal, slug: string, part: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const asked = UNUSED_PART.exec(part)?.[1];
  return unusedText(ws.slug, await unusedSetup(ctx.dbRead, p.orgId, ws, windowOf(asked ? Number(asked) : undefined)));
}
