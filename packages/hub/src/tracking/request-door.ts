/**
 * A space's request door (VAN-3029, VAN-3103): the one request kind a space
 * takes, found by the space's slug or the kind's prefix, for someone who may
 * file there. The form, a draft of it, and the list of where a person may ask
 * all come through here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { requireFiles } from '../filers.ts';
import { HttpError } from '../http.ts';
import { jobKindOf, jobOf, kindNamed, kindsIn, type KindRow } from './kinds.ts';
import { isRequest } from './risk.ts';
import { ownDesk } from './projects.ts';
import { filesSql } from './sql-rules.ts';

export interface RequestDoor {
  /** The space's request kind; a person's own space that nobody has asked anything of yet has none, so it has no id until the first request or draft makes it. */
  readonly kind: KindRow;
  /** The space as its member opens it; absent for a filer or a stakeholder. */
  readonly mine?: AccessibleWorkspace;
}

/** The door named by a space or a prefix. Its members and the filers it names file there (VAN-2027); into a person's own space only their manager does (VAN-3155 point 19). Anyone else is told whom to ask. */
export async function requestDoor(ctx: AppContext, p: Principal, named: string): Promise<RequestDoor> {
  const kind = (await kindNamed(ctx.db, p.orgId, named)) ?? (await jobKindOf(ctx.db, p.orgId, { slug: named }, 'request')) ?? (await ownDesk(ctx.db, p.orgId, named));
  if (!kind || !isRequest(kind.definition)) throw new HttpError(404, `no space or kind of request ${named}`);
  const mine = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === kind.workspace_id);
  if (!mine || mine.kind === 'personal') await requireFiles(ctx.db, p, kind.workspace_id);
  return { kind, ...(mine ? { mine } : {}) };
}

/** A space a person may ask for something, by name, and the address of its form. */
export interface AskPlace {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
  /** The person it goes to, by address or by name, when it is the own space of someone the reader manages. */
  readonly person?: string;
}

/** Every space that takes requests from this person, by name: the shared ones that keep a request list and take writes (a live copy of a tracker takes none), then the own space of each person they manage, by that person's name. */
export async function placesToAsk(ctx: AppContext, p: Principal): Promise<AskPlace[]> {
  const spaces = await ctx.dbRead.query<{ id: string; slug: string; name: string; own: boolean; email: string | null }>(`select w.id, w.slug, w.kind = 'personal' as own, u.email, case when w.kind = 'personal' then coalesce(u.display_name, u.email, w.name) else w.name end as name from workspaces w left join users u on u.id = w.owner_user_id where w.org_id = $1 and w.disabled_at is null and not w.read_only and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live) and (w.kind <> 'personal' or u.disabled_at is null) and ${filesSql('w.id', '$2::text')} order by own, name, w.slug`, [p.orgId, p.userId]);
  if (!spaces.length) return [];
  const shared = spaces.filter((s) => !s.own).map((s) => s.id);
  const doors = new Set((shared.length ? await kindsIn(ctx.dbRead, p.orgId, shared) : []).filter((k) => jobOf(k.definition) === 'request').map((k) => k.workspace_id));
  return spaces.filter((s) => s.own || doors.has(s.id)).map((s) => ({ slug: s.slug, name: s.name, href: `/request/${encodeURIComponent(s.slug)}`, ...(s.own ? { person: s.email ?? s.name } : {}) }));
}
