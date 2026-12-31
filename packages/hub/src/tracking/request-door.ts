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
import { filesSql } from './sql-rules.ts';

export interface RequestDoor {
  readonly kind: KindRow;
  /** The space as its member opens it; absent for a filer or a stakeholder. */
  readonly mine?: AccessibleWorkspace;
}

/** The door named by a space or a prefix. Its members and the filers it names file there (VAN-2027); anyone else is told whom to ask. */
export async function requestDoor(ctx: AppContext, p: Principal, named: string): Promise<RequestDoor> {
  const kind = (await kindNamed(ctx.db, p.orgId, named)) ?? (await jobKindOf(ctx.db, p.orgId, { slug: named }, 'request'));
  if (!kind || !isRequest(kind.definition)) throw new HttpError(404, `no space or kind of request ${named}`);
  const mine = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === kind.workspace_id);
  if (!mine) await requireFiles(ctx.db, p, kind.workspace_id);
  return { kind, ...(mine ? { mine } : {}) };
}

/** A space a person may ask for something, by name, and the address of its form. */
export interface AskPlace {
  readonly slug: string;
  readonly name: string;
  readonly href: string;
}

/** Every shared space that takes requests from this person, by name. */
export async function placesToAsk(ctx: AppContext, p: Principal): Promise<AskPlace[]> {
  const spaces = await ctx.dbRead.query<{ id: string; slug: string; name: string }>(`select w.id, w.slug, w.name from workspaces w where w.org_id = $1 and w.kind <> 'personal' and w.disabled_at is null and ${filesSql('w.id', '$2::text')} order by w.name, w.slug`, [p.orgId, p.userId]);
  if (!spaces.length) return [];
  const doors = new Set((await kindsIn(ctx.dbRead, p.orgId, spaces.map((s) => s.id))).filter((k) => jobOf(k.definition) === 'request').map((k) => k.workspace_id));
  return spaces.filter((s) => doors.has(s.id)).map((s) => ({ slug: s.slug, name: s.name, href: `/request/${encodeURIComponent(s.slug)}` }));
}
