/** The agent templates a test's runtime tells the hub of (ORC-2008), in place of a runtime. */
import type { z } from 'zod';
import type { AppContext } from '../context.ts';
import { AnnounceSchema, takeTemplates } from './announce.ts';
import { agentShelf, type ShelfTold } from './shelf.ts';
import { agentTemplates } from './store.ts';

/** One template as a test names it: what it leaves out is a tested version 1 a lead owns. */
export type Told = { readonly name: string } & Partial<z.input<typeof AnnounceSchema>['templates'][number]>;

/** Tells the hub of these templates beside the ones it was told of. The first list an organization hears is approved as it stands. */
export async function tell(ctx: AppContext, orgId: string, ...list: readonly Told[]): Promise<void> {
  const named = new Set(list.map((t) => t.name));
  const kept = (await agentTemplates(ctx.db, orgId)).flatMap((t) => (t.offered && t.now && !named.has(t.name) ? [{ name: t.name, version: t.now.version, mark: t.now.mark, reaches: t.now.reaches, ...t.now.facts }] : []));
  const told = list.map((t) => ({ title: t.name, version: 1, mark: `copy-${t.version ?? 1}`, reaches: 'the shop', owner: 'lead@example.com', model: 'claude-model', tested: 'passed', ...t }));
  await takeTemplates(ctx, orgId, AnnounceSchema.parse({ templates: [...kept, ...told], shelf: await agentShelf(ctx.db, orgId) }));
}

/** Tells the hub of the shelf beside the templates it was told of. */
export async function tellShelf(ctx: AppContext, orgId: string, ...shelf: readonly ShelfTold[]): Promise<void> {
  const kept = (await agentTemplates(ctx.db, orgId)).flatMap((t) => (t.offered && t.now ? [{ name: t.name, version: t.now.version, mark: t.now.mark, reaches: t.now.reaches, ...t.now.facts }] : []));
  await takeTemplates(ctx, orgId, AnnounceSchema.parse({ templates: kept, shelf }));
}

/** Gives templates to everyone, as an admin would. */
export async function openToAll(ctx: Pick<AppContext, 'db'>, orgId: string, ...names: readonly string[]): Promise<void> {
  for (const name of names) await ctx.db.query("insert into agent_template_access (org_id, template, subject_kind, subject_id) values ($1, $2, 'org', $1) on conflict do nothing", [orgId, name]);
}
