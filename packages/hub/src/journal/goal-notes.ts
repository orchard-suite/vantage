/**
 * A journal day notes the goals it names (VAN-3085). When a day is saved,
 * each goal its text names by key gets a note from the writer: the lines
 * that name it, and a link back to the day. The note's key is made from
 * the goal, the day, and those lines, so a save that leaves them as they
 * were notes nothing; a save that changes them notes again, and the goal
 * shows the newest note from the day. A goal the writer may not note is
 * passed over. Since the day's own note stands, any other note on that
 * goal from the same day is answered unchanged (`dayNames`).
 */
import { createHash } from 'node:crypto';
import { keysIn } from '@vantage/model';
import { itemsByKey } from '../tracking/keys.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import { note } from '../tracking/write.ts';
import { dayText } from './store.ts';

/** The lines of a day that name a key, as written, with their bullets. */
export function linesNaming(text: string, key: string): string {
  const named = new RegExp(`(?<![\\w./#:@-])${key}(?![\\w]|-\\w|\\.\\d)`);
  return text
    .split('\n')
    .filter((l) => named.test(l))
    .map((l) => l.trimEnd())
    .join('\n');
}

/** The link to one journal day on the hub. */
export const dayLink = (ctx: Pick<AppContext, 'config'>, slug: string, day: string): string => `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(slug)}?tab=journal&day=${day}`;

/** Whether a link is a day of a journal on this hub whose text names the key: that day's own note on the goal stands. */
export async function dayNames(ctx: AppContext, orgId: string, link: string, key: string): Promise<boolean> {
  const base = `${ctx.config.PUBLIC_URL}/w/`;
  if (!link.startsWith(base)) return false;
  const url = new URL(link);
  const day = url.searchParams.get('day');
  const slug = decodeURIComponent(url.pathname.split('/')[2] ?? '');
  if (url.searchParams.get('tab') !== 'journal' || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !slug) return false;
  const ws = (await ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where org_id = $1 and slug = $2', [orgId, slug]))[0];
  return ws ? linesNaming((await dayText(ctx, ws, day)).text, key) !== '' : false;
}

/** Notes each goal a saved day names; answers the goals it noted. */
export async function noteGoals(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly org_id: string }, day: string, text: string): Promise<string[]> {
  const keys = keysIn(text);
  if (!keys.length) return [];
  // A day names a goal by any key it ever held (VAN-3144).
  const named = await itemsByKey(ctx.db, ws.org_id, keys);
  const goals = named.size
    ? await ctx.db.query<{ key: string }>(
        `select i.key from items i join item_kinds k on k.id = i.kind_id
          where i.org_id = $1 and i.id = any($2::text[]) and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal'`,
        [ws.org_id, [...new Set(named.values())]],
      )
    : [];
  if (!goals.length) return [];
  const slug = (await ctx.db.query<{ slug: string }>('select slug from workspaces where id = $1', [ws.id]))[0]?.slug ?? ws.id;
  const from = dayLink(ctx, slug, day);
  const noted: string[] = [];
  for (const g of goals) {
    const lines = linesNaming(text, g.key);
    if (!lines) continue;
    const body = `From the journal, ${day}:\n\n${lines}`.slice(0, NOTE_MAX);
    const key = `journal:${ws.id}:${day}:${g.key}:${createHash('sha256').update(lines).digest('hex').slice(0, 16)}`;
    try {
      const r = await note(ctx, p, g.key, body, key, from, undefined, true);
      if (r.status === 'done') noted.push(g.key);
    } catch (err) {
      ctx.log.info('journal.goal.skipped', { workspaceId: ws.id, day, goal: g.key, reason: (err as Error).message });
    }
  }
  if (noted.length) ctx.log.info('journal.goals.noted', { workspaceId: ws.id, day, goals: noted });
  return noted;
}
