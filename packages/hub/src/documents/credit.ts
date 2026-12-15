/**
 * Crediting cleaned-up work to its author (VAN-3185): an admin who moved and
 * tidied a person's documents credits every save they ran on them to that
 * person. Who ran each save stays on the version and in the audit log
 * (VAN-3102); only the credit, which every byline reads, changes. A dry run
 * says what would change.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit, type Surface } from '../audit.ts';
import { maybe } from '../db/db.ts';
import { notFound } from '../http.ts';

export interface CreditInput {
  /** The space whose documents are credited, by slug. */
  readonly workspace: string;
  /** Only these documents, by slug; every document of the space when left out. */
  readonly documents?: readonly string[] | undefined;
  /** Whose saves are credited away: the person who ran the cleanup. */
  readonly from: string;
  /** Whose work it is. */
  readonly to: string;
  readonly dryRun: boolean;
}

export interface Credited {
  readonly document: string;
  readonly versions: number;
  readonly made: boolean;
}

/** Credits the saves `from` ran on a space's documents to `to`, and the documents `from` made; answers each document it changed. */
export async function creditWork(ctx: AppContext, p: Principal, who: string, surface: Surface, input: CreditInput): Promise<Credited[]> {
  const space = await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [p.orgId, input.workspace]);
  if (!space) throw notFound(`space ${input.workspace}`);
  const docs = await ctx.db.query<{ id: string; slug: string }>('select id, slug from documents where workspace_id = $1 and ($2::text[] is null or slug = any($2::text[])) order by slug', [space.id, input.documents ?? null]);
  const missing = (input.documents ?? []).filter((s) => !docs.some((d) => d.slug === s));
  if (missing.length) throw notFound(`no document ${missing.join(', ')} in ${input.workspace}`);
  const ids = docs.map((d) => d.id);
  const counts = await ctx.db.query<{ document_id: string; n: number }>(
    'select document_id, count(*)::int as n from versions where document_id = any($1::text[]) and author_user_id = $2 and credit_user_id is distinct from $3 group by document_id',
    [ids, input.from, input.to],
  );
  const made = new Set((await ctx.db.query<{ id: string }>('select id from documents where id = any($1::text[]) and created_by = $2', [ids, input.from])).map((r) => r.id));
  const out = docs
    .map((d) => ({ document: d.slug, versions: counts.find((c) => c.document_id === d.id)?.n ?? 0, made: made.has(d.id) }))
    .filter((c) => c.versions > 0 || c.made);
  if (input.dryRun || !out.length) return out;
  await ctx.db.transaction(async (tx) => {
    await tx.query('update versions set credit_user_id = $3 where document_id = any($1::text[]) and author_user_id = $2', [ids, input.from, input.to]);
    await tx.query('update documents set created_by = $3 where id = any($1::text[]) and created_by = $2', [ids, input.from, input.to]);
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'document.credit', surface, target: `workspace:${space.id}`, details: { from: input.from, to: input.to, documents: out } });
  });
  ctx.log.info('document.credited', { workspaceId: space.id, documents: out.length, versions: out.reduce((n, c) => n + c.versions, 0) });
  return out;
}
