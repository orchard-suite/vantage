/**
 * A space's list of tags (VAN-3219): the plain words its items may carry,
 * each with a hint for when it applies. Its leads set the whole list, as
 * they set its kinds and their rules (VAN-3179); an area keeps its space's.
 */
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { audit } from './audit.ts';
import { badRequest } from './http.ts';
import { requireLead } from './leads.ts';
import { workspaceAt } from './text/workspace-at.ts';
import { saveSpaceTags, spaceTags, SpaceTagsSchema, tagsLine, type SpaceTag } from './tracking/tags.ts';

/** The space's tags (`~` is the caller's own), as a line; with `tags`, its whole list set first. */
export async function spaceTagsAct(ctx: AppContext, p: Principal, by: string, slug: string, tags: readonly SpaceTag[] | undefined): Promise<string> {
  const ws = await workspaceAt(ctx, p, slug, tags ? 'author' : 'viewer');
  if (!tags) return `${ws.slug} ${tagsLine(await spaceTags(ctx.db, ws.id))}`;
  if (ws.area_of) throw badRequest(`${ws.slug} is an area, and keeps its space's tags; set them on its space`);
  const parsed = SpaceTagsSchema.safeParse(tags);
  if (!parsed.success) throw badRequest(`tags is the whole list, each {name, hint}: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  await requireLead(ctx.db, p, ws, 'tags');
  const was = (await spaceTags(ctx.db, ws.id)).map((t) => t.name);
  await saveSpaceTags(ctx.db, ws.id, parsed.data);
  const now = parsed.data.map((t) => t.name);
  const gone = was.filter((n) => !now.includes(n));
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.tags', surface: p.surface, target: `workspace:${ws.id}`, details: { tags: now } });
  return `${ws.slug} ${tagsLine(parsed.data)}${gone.length ? `. Items that carry ${gone.join(', ')} keep it; no change adds it again` : ''}`;
}
