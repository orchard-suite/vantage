/**
 * Names who answers for a diagram or a repository (VAN-0004). A diagram
 * that holds a page keeps its owner where every page does (page_keep); the
 * rest are kept here. Whoever writes its space may name an owner while
 * nobody does; after that, that person or a lead of the space.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { requireWorkspaceById, workspaceRole } from '../authz.ts';
import { whoOf } from '../decisions/write.ts';
import { documentById } from '../documents/repo.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { queueDetectors } from '../insights/queue.ts';
import { isLead } from '../leads.ts';
import { personPrincipal } from '../models/desk.ts';
import { keepPageAs } from '../pages/act.ts';
import { keepOf } from '../pages/kept.ts';
import { ownerOf } from '../tracking/owner.ts';
import { measureEstate } from './measure.ts';
import { spotNamed, spotSubject, type DarkSpot } from './spots.ts';

/** Names the person who answers for a thing, and measures its space again; answers the thing as it stands then. */
export async function nameOwner(ctx: AppContext, p: Principal, spot: DarkSpot, who: string, surface: Surface): Promise<DarkSpot | undefined> {
  const { thing } = spot;
  const ws = await requireWorkspaceById(ctx.db, p, spot.workspaceId, 'author');
  if (thing.kind === 'area') throw badRequest(`${thing.name} is an area: its steward is named in the scope tree (guide#scopes)`);
  if (thing.kind === 'diagram' && (await keepOf(ctx.db, thing.key))) {
    const document = await documentById(ctx.db, thing.key);
    if (!document) throw notFound('document');
    await keepPageAs(ctx, p, { workspace: ws, document }, { owner: who }, surface);
  } else {
    if (thing.owner && thing.owner.id !== p.userId && !(await isLead(ctx.db, p, ws))) throw forbidden(`${thing.name} has an owner: they, or a lead of ${ws.slug}, name the next one`);
    const next = await ownerOf(ctx.db, p, who);
    if (next.kind !== 'user') throw badRequest('one person owns it, never a team: name them by email, or me');
    const person = await personPrincipal(ctx.db, next.id);
    if (!person || (await workspaceRole(ctx.db, person, ws.id)) !== 'author') throw badRequest(`${who} may not write in ${ws.slug}, so they could not answer for ${thing.name}`);
    await ctx.db.transaction(async (tx) => {
      await tx.query('insert into thing_owners (org_id, kind, key, owner_id, named_by) values ($1, $2, $3, $4, $5) on conflict (org_id, kind, key) do update set owner_id = excluded.owner_id, named_by = excluded.named_by, named_at = now()', [p.orgId, thing.kind, thing.key, next.id, p.userId]);
      await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'estate.owner', surface, target: `${thing.kind}:${thing.key}`, details: { from: thing.owner?.id ?? null, to: next.id } });
    });
    await queueDetectors(ctx, p.orgId);
  }
  await measureEstate(ctx, p.orgId);
  return spotNamed(ctx.db, p.orgId, spotSubject(thing));
}
