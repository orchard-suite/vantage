/**
 * A twin restricted space folds into its space as areas (VAN-2033 point 9):
 * a team that kept what it protects in a second space keeps it in areas of
 * its own space instead, and the twin space is gone. A Platform admin folds
 * it in one act, after a dry run that says what the act would do.
 *
 * The twin's row becomes the area named `area`: its id and slug stay, so
 * every document, record, and item keeps its key, its history, and its
 * links, and the old address answers with that area for the people it
 * clears and with nothing for anyone else. What the act names in `split`
 * goes into another area of the space first, made when there is none. The
 * people who could read the twin are cleared for every area it fills: its
 * grants, set by hand so the scope tree's sync never changes them, and its
 * owner, who stewards each area the act makes. What in it was not secret
 * leaves by the steward's moves out.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentAct, usedGrant } from '../grants/write.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { RESTRICTED, type WorkspaceRow } from '../authz.ts';
import { overrides } from '../roles.ts';
import { setRole } from '../workspace-members.ts';
import { areaNamed, areaNames, makeArea } from './space-area.ts';
import { carryDocument, carryRegistry, clearLike, type Carrier } from './carry.ts';

export interface FoldInput {
  /** The twin restricted space, by slug. */
  readonly twin: string;
  /** The space it folds into, by slug. */
  readonly into: string;
  /** The area the twin becomes, from the estate's list. */
  readonly name: string;
  /** Documents (by slug) and registries (by prefix) that go into another area of the space, by its name. */
  readonly split?: readonly { readonly thing: string; readonly area: string }[] | undefined;
  readonly dryRun: boolean;
}

/** One thing the act sends to another area. */
interface Sent {
  readonly kind: 'document' | 'registry';
  readonly id: string;
  readonly label: string;
  readonly area: string;
}

const bySlug = (ctx: AppContext, orgId: string, slug: string): Promise<WorkspaceRow | undefined> => maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [orgId, slug]);

/** Folds a twin restricted space into a space as its areas, or with dryRun says what it would do. Answers in lines. */
export async function foldTwin(ctx: AppContext, p: Principal, input: FoldInput): Promise<string> {
  if (!overrides(p)) throw forbidden('only a Platform admin folds a restricted space into another as an area');
  const grant = input.dryRun ? null : await agentAct(ctx, p, 'fold', 'an agent drafts a fold with dryRun: true; a Platform admin applies it');
  const [twin, space] = await Promise.all([bySlug(ctx, p.orgId, input.twin), bySlug(ctx, p.orgId, input.into)]);
  if (!twin) throw notFound(`space ${input.twin}`);
  if (!space) throw notFound(`space ${input.into}`);
  if (twin.id === space.id) throw badRequest('a space is never an area of itself');
  if (twin.kind !== 'team' || twin.level !== RESTRICTED) throw badRequest(`${twin.slug} is not a restricted team space; only a twin that keeps what its space protects folds in`);
  if (space.kind !== 'team') throw badRequest(`${space.slug} is not a team space; an area belongs to a team's or a program's space`);
  if (twin.sister_id || space.sister_id === twin.id) throw badRequest(`${twin.slug} is a tracker mirror or has one; cut the mirror over and unlink it first`);
  if (await maybe(ctx.db, 'select 1 as x from workspaces where area_of = $1 and disabled_at is null', [twin.id])) throw badRequest(`${twin.slug} has areas of its own; an area has none, so its steward moves each one's things out and removes it first`);
  const names = await areaNames(ctx.db, p.orgId);
  const named = (n: string): string => {
    const hit = names.find((x) => x.toLowerCase() === n.trim().toLowerCase());
    if (!hit) throw badRequest(`a folded space protects what it holds, so each area takes a name from this estate's list: ${names.join(', ')}`);
    return hit;
  };
  const name = named(input.name);
  if (await areaNamed(ctx.db, space.id, name)) throw badRequest(`${space.slug} has a ${name} area already; the twin becomes an area of its own name, and split sends things into the one that is there`);
  const sent = await sentOf(ctx, twin, input.split ?? [], named);
  if (sent.some((s) => s.area === name)) throw badRequest(`what goes into ${name} stays in the twin, which becomes ${name}; split names only the things that go into another area`);
  const [held] = await ctx.db.query<{ documents: number; registries: number; items: number; cleared: number }>(
    `select (select count(*)::int from documents where workspace_id = $1) as documents,
            (select count(*)::int from decision_registries where workspace_id = $1) as registries,
            (select count(*)::int from items where workspace_id = $1) as items,
            (select count(*)::int from grants where workspace_id = $1) as cleared`,
    [twin.id],
  );
  const steward = twin.owner_user_id ?? p.userId;
  const others = [...new Set(sent.map((s) => s.area))];
  const lines = [
    `${input.dryRun ? 'would fold' : 'folded'} ${twin.slug} into ${space.slug} as its ${name} area, at the same address`,
    ...others.map((a) => `${input.dryRun ? 'would send' : 'sent'} to its ${a} area: ${sent.filter((s) => s.area === a).map((s) => s.label).join(', ')}`),
    `${held!.documents} documents, ${held!.registries} registries, and ${held!.items} items keep their keys, their history, and their links; a document keeps its folder`,
    `the ${held!.cleared} grants that read ${twin.slug} clear people for ${[name, ...others].join(' and ')}, its owner stewards them, and nobody else sees they exist`,
    ...(twin.scope || twin.program ? [`it leaves its place in the scope tree: it is part of ${space.slug} now`] : []),
    `what in it is not secret, its steward moves out to ${space.slug} with why: vantage_move for documents and registries, and vantage_item area false for items`,
  ];
  if (input.dryRun) return lines.join('\n');
  const by: Carrier = { orgId: p.orgId, userId: p.userId, who: p.userId, surface: p.surface, why: `folded from ${twin.slug}` };
  for (const a of others) {
    const area = (await areaNamed(ctx.db, space.id, a)) ?? (await makeArea(ctx, p, space, a, steward));
    await ctx.db.transaction((tx) => clearLike(tx, twin.id, area));
    if (twin.owner_user_id) await ctx.db.transaction((tx) => setRole(tx, area, 'user', twin.owner_user_id!, 'author'));
    for (const s of sent.filter((x) => x.area === a)) await (s.kind === 'document' ? carryDocument(ctx, by, s.id, area) : carryRegistry(ctx, by, s.id, area));
  }
  await ctx.db.transaction(async (tx) => {
    await tx.query("update grants set origin = 'hand', via = null where workspace_id = $1", [twin.id]);
    if (twin.owner_user_id) await setRole(tx, twin, 'user', twin.owner_user_id, 'author');
    await tx.query("update workspaces set kind = 'area', area_of = $2, area_name = $3, scope = null, program = null, owner_user_id = null, steward_user_id = $4 where id = $1", [twin.id, space.id, name, steward]);
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'area.fold', surface: p.surface, target: `workspace:${twin.id}`, details: { space: space.id, name, steward, split: sent.map((s) => ({ kind: s.kind, id: s.id, area: s.area })), ...held } });
  });
  ctx.log.info('area.folded', { workspaceId: twin.id, space: space.id, name, split: sent.length });
  await usedGrant(ctx, p, grant, `folded ${twin.slug} into ${space.slug} as its ${name} area`);
  return lines.join('\n');
}

/** What `split` names, found in the twin: a document by its slug, or a registry by its prefix. */
async function sentOf(ctx: AppContext, twin: WorkspaceRow, split: readonly { thing: string; area: string }[], named: (n: string) => string): Promise<Sent[]> {
  const out: Sent[] = [];
  for (const s of split) {
    const thing = s.thing.trim().replace(new RegExp(`^${twin.slug}/`), '');
    const area = named(s.area);
    const doc = await maybe<{ id: string }>(ctx.db, 'select id from documents where workspace_id = $1 and slug = $2', [twin.id, thing]);
    if (doc) {
      out.push({ kind: 'document', id: doc.id, label: `${twin.slug}/${thing}`, area });
      continue;
    }
    const reg = await maybe<{ id: string }>(ctx.db, 'select id from decision_registries where workspace_id = $1 and prefix = $2', [twin.id, thing.toUpperCase()]);
    if (!reg) throw notFound(`${s.thing} in ${twin.slug}: split names a document by its slug or a registry by its prefix`);
    out.push({ kind: 'registry', id: reg.id, label: `registry ${thing.toUpperCase()}`, area });
  }
  return out;
}
