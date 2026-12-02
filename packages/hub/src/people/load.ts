/**
 * A person's load (VAN-3088): the open work items they own and the pace
 * they finish them at. It is a fact the person reads on My work, whoever
 * may read numbers about people reads in analytics (VAN-3094), and the
 * catalog carries on the person for their manager; never an insight. Open counts every work item in a workspace in
 * service, a mirrored one too. Pace counts each item on the day it finished,
 * which for an imported or mirrored ticket is the day its tracker closed it
 * (VAN-3038), so a person's history in another tracker counts as theirs.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { inService } from '../in-service.ts';

/** The fewest open items that can be too many. */
export const LOAD_MIN = 8;
/** How many weeks of work at a person's own pace is too many. */
export const LOAD_WEEKS = 8;
/** The days pace is measured over, or fewer when the organization's oldest item is younger. */
export const LOAD_WINDOW_DAYS = 90;

const DAY = 86_400_000;
const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base', '')";
const WORK = `${ROOT} <> all(array[${NOT_WORK.map((r) => `'${r}'`).join(', ')}])`;
const MIRRORED = 'exists (select 1 from workspace_mirrors m where m.workspace_id = i.workspace_id and m.live)';

export interface Load {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  /** Open work items they own. */
  readonly open: number;
  /** Of those, how many sit in a workspace mirrored from another tracker. */
  readonly mirrored: number;
  /** Work items of theirs that finished in the window. */
  readonly finished: number;
  readonly perWeek: number;
  /** Open items over weekly pace; null when they finished none in the window. */
  readonly weeks: number | null;
  /** More than LOAD_MIN open and more than LOAD_WEEKS weeks of work, or none finished. */
  readonly over: boolean;
  /** The weeks pace was measured over. */
  readonly window: number;
}

/** Which load to read: every person in the organization, some people, only work in some workspaces, or only work under a scope. */
export interface LoadWhere {
  readonly users?: readonly string[];
  readonly workspaces?: readonly string[];
  readonly scope?: string;
}

const SCOPE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';

/** The weeks pace is measured over: the window, or since the organization's oldest item finished or was opened, if that is later. */
async function windowWeeks(db: Db, orgId: string, now: Date): Promise<number> {
  const first = await maybe<{ at: Date | null }>(db, 'select least(min(i.state_since), min(i.created_at)) as at from items i where i.org_id = $1', [orgId]);
  const days = first?.at ? Math.min(LOAD_WINDOW_DAYS, Math.max(7, Math.ceil((now.getTime() - new Date(first.at).getTime()) / DAY))) : LOAD_WINDOW_DAYS;
  return days / 7;
}

/** Each person who owns open work, with their load: those over first, then the most weeks of work. */
export async function loadsOf(db: Db, orgId: string, now: Date, where: LoadWhere = {}): Promise<Load[]> {
  const weeks = await windowWeeks(db, orgId, now);
  const params: unknown[] = [orgId, new Date(now.getTime() - weeks * 7 * DAY)];
  let narrow = '';
  if (where.users) {
    params.push([...where.users]);
    narrow += ` and i.owner_id = any($${params.length}::text[])`;
  }
  if (where.workspaces) {
    params.push([...where.workspaces]);
    narrow += ` and i.workspace_id = any($${params.length}::text[])`;
  }
  if (where.scope) {
    params.push(where.scope);
    narrow += ` and ${SCOPE} in (with recursive under(id) as (select id from scopes where org_id = $1 and id = $${params.length} union select s.id from scopes s join under u on s.parent = u.id where s.org_id = $1) select id from under)`;
  }
  const rows = await db.query<{ user_id: string; name: string | null; email: string | null; open: number; mirrored: number; finished: number }>(
    `select i.owner_id as user_id, u.display_name as name, u.email,
            count(*) filter (where i.class in ('not-started', 'in-progress'))::int as open,
            count(*) filter (where i.class in ('not-started', 'in-progress') and ${MIRRORED})::int as mirrored,
            count(*) filter (where i.class = 'done' and i.state_since > $2)::int as finished
       from items i join item_kinds k on k.id = i.kind_id left join users u on u.id = i.owner_id
      where i.org_id = $1 and i.owner_kind = 'user' and (i.class in ('not-started', 'in-progress') or (i.class = 'done' and i.state_since > $2))
        and ${WORK} and ${inService('i.workspace_id')}${narrow}
      group by i.owner_id, u.display_name, u.email`,
    params,
  );
  return rows
    .map((r) => loadOf({ userId: r.user_id, name: r.name ?? r.email ?? 'a person', email: r.email, open: r.open, mirrored: r.mirrored, finished: r.finished }, weeks))
    .filter((l) => l.open > 0)
    .sort(byLoad);
}

/** Those over first, then the most weeks of work, then the most open. */
export const byLoad = (a: Load, b: Load): number => Number(b.over) - Number(a.over) || (b.weeks ?? Infinity) - (a.weeks ?? Infinity) || b.open - a.open || a.name.localeCompare(b.name);

/** One person's load from their counts over a window of `window` weeks. */
export function loadOf(c: Pick<Load, 'userId' | 'name' | 'email' | 'open' | 'mirrored' | 'finished'>, window: number): Load {
  const perWeek = c.finished / window;
  const weeks = perWeek > 0 ? c.open / perWeek : null;
  return { ...c, perWeek, weeks, over: c.open > LOAD_MIN && (weeks === null || weeks > LOAD_WEEKS), window };
}

/** About how many weeks of work, in words: "about 6 weeks", or "none finished in 13 weeks". */
export function weeksText(l: Load): string {
  if (l.weeks === null) return `none finished in ${Math.round(l.window)} weeks`;
  const w = Math.max(1, Math.round(l.weeks));
  return `about ${w} week${w === 1 ? '' : 's'}`;
}

/** A load in a few words: "14 open (9 mirrored), 2.5 finished a week, about 6 weeks of work". */
export function loadText(l: Load): string {
  const mirrored = l.mirrored ? ` (${l.mirrored} mirrored)` : '';
  return l.weeks === null ? `${l.open} open${mirrored}, ${weeksText(l)}` : `${l.open} open${mirrored}, ${Math.round(l.perWeek * 10) / 10} finished a week, ${weeksText(l)} of work`;
}
