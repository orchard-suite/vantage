/**
 * The estate's agent templates (ORC-0060). Each is an entry of the
 * catalog's `agent_template` blueprint, which the runtime that runs it
 * writes, and a named agent here that signs in with a token of its own
 * (GRF-5009). The hub reads them through its catalog setting (CATALOG_ASK)
 * and offers a person only those the catalog lets them see: a template held
 * for vetting is seen by its vetting audience alone (ORY-2005), so the hub
 * keeps no list of its own. Handing an item to one delegates it to that
 * template's agent (VAN-3024), which fires its routines and goes onto the
 * broker as every item event does. The hub runs no sandbox and calls no
 * runtime.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { scopeReaches, type TokenScope } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { personOf } from '../standards/steward.ts';
import { findItem } from '../tracking/access.ts';
import { isOwner } from '../tracking/owner.ts';
import type { ItemState } from '../tracking/state.ts';
import { put, type WriteAnswer } from '../tracking/write.ts';
import { installedWorkspaces } from '../jobs/install.ts';
import { catalogCall } from './ask.ts';
import { catalogAsk } from './setting.ts';

/** The catalog blueprint each agent template is an entry of. */
export const TEMPLATE_BLUEPRINT = 'agent_template';
/** The most templates one read takes; an estate keeps a handful. */
const ROWS = 200;

const text = z.string().nullish().transform((v) => v?.trim() || null);
const EntitySchema = z
  .object({
    key: z.string().min(1),
    title: z.string().nullish(),
    fields: z
      .object({ version: z.number().nullish(), owner: text, discipline: text, model: text, offered: text, tested: text })
      .loose()
      .default({ version: null, owner: null, discipline: null, model: null, offered: null, tested: null }),
  })
  .loose();
const ListSchema = z.object({ entities: z.array(EntitySchema).default([]) }).loose();
const LetsInSchema = z.object({ letsIn: z.boolean() }).loose();

/** One template a person may hand an item to. */
export interface Template {
  /** Its name, the catalog's key, and its agent's name here. */
  readonly name: string;
  readonly title: string;
  /** change: the desk for a repository; work: does the work and a person accepts it. */
  readonly discipline: string | null;
  readonly version: number | null;
  /** Who answers for it, by sign-in. */
  readonly owner: string | null;
  readonly model: string | null;
  /** Whether this version's tests passed; until they do it serves only its first group. */
  readonly tested: string | null;
  /** The agent here an item handed to it is delegated to. */
  readonly agentId: string;
}

/** What an item offers a person: the templates, whether they may hand it (only its owner delegates), and why the catalog did not answer when it did not. */
export interface Offer {
  readonly templates: readonly Template[];
  readonly mayHand: boolean;
  readonly error?: string;
}

/** The kinds a template's `offered` field names, as the runtime writes it: prefixes joined by commas. */
export function offeredKinds(offered: string | null): readonly string[] {
  return (offered ?? '').split(',').map((k) => k.trim().toUpperCase()).filter(Boolean);
}

/** The agents named for templates that a live token signs in, each with the workspaces its tokens reach. */
async function templateAgents(ctx: AppContext, orgId: string, names: readonly string[]): Promise<Map<string, { id: string; scopes: TokenScope[] }>> {
  const rows = names.length
    ? await ctx.db.query<{ id: string; name: string; scope: TokenScope }>(
        "select a.id, a.name, t.scope from agents a join tokens t on t.agent_id = a.id where a.org_id = $1 and a.revoked_at is null and a.client = 'token' and a.name = any($2::text[]) and t.revoked_at is null and (t.expires_at is null or t.expires_at > now()) order by a.created_at desc",
        [orgId, names],
      )
    : [];
  const out = new Map<string, { id: string; scopes: TokenScope[] }>();
  for (const row of rows) {
    // A template agent's installs reach is the workspaces its template is installed in now (VAN-3106).
    const r = row.scope.reach === 'installs' ? { ...row, scope: { ...row.scope, workspaceIds: await installedWorkspaces(ctx.db, orgId, row.name) } } : row;
    const at = out.get(r.name);
    // The newest agent named for a template is its agent; an older one left behind is not.
    if (!at) out.set(r.name, { id: r.id, scopes: [r.scope] });
    else if (at.id === r.id) at.scopes.push(r.scope);
  }
  return out;
}

/**
 * The templates the person may hand this item to: offered on its kind, with
 * an agent here whose token reaches its workspace, and seen by the person as
 * the catalog shows it to them. Undefined when the hub reads no catalog.
 */
export async function offerFor(ctx: AppContext, p: Principal, item: ItemState): Promise<Offer | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const mayHand = isOwner(item.owner, p);
  const log = ctx.log.child({ task: 'catalog.templates' });
  const started = Date.now();
  try {
    const kind = item.key.slice(0, item.key.lastIndexOf('-')).toUpperCase();
    const listed = ListSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=version,owner,discipline,model,offered,tested&limit=${ROWS}`)).entities;
    const onKind = listed.filter((e) => offeredKinds(e.fields.offered).includes(kind));
    const agents = await templateAgents(ctx, p.orgId, onKind.map((e) => e.key));
    const reachable = onKind.filter((e) => agents.get(e.key)?.scopes.some((s) => scopeReaches(s, item.workspaceId)));
    const person = await personOf(ctx.db, p);
    const seen = await Promise.all(
      reachable.map(async (e) => LetsInSchema.parse(await catalogCall(ctx, p.orgId, setting, 'POST', '/v1/access/lets-in', { address: person, entity: `${TEMPLATE_BLUEPRINT}:${e.key}` })).letsIn),
    );
    const templates = reachable
      .filter((_, n) => seen[n])
      .map((e): Template => ({ name: e.key, title: e.title?.trim() || e.key, discipline: e.fields.discipline, version: e.fields.version ?? null, owner: e.fields.owner, model: e.fields.model, tested: e.fields.tested, agentId: agents.get(e.key)!.id }))
      .sort((a, b) => a.title.localeCompare(b.title));
    log.info('catalog.templates.offered', { item: item.key, listed: listed.length, onKind: onKind.length, offered: templates.length, ms: Date.now() - started });
    return { templates, mayHand };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'the catalog did not answer in time' : (err as Error).message;
    log.warn('catalog.templates.failed', { item: item.key, error, ms: Date.now() - started });
    return { templates: [], mayHand, error };
  }
}

/** The templates one item offers its reader, by key. */
export async function itemOffer(ctx: AppContext, p: Principal, ref: string): Promise<Offer> {
  const found = await findItem(ctx, p, ref);
  const offer = await offerFor(ctx, p, found.item);
  if (!offer) throw new HttpError(404, 'this hub reads no catalog, so it offers no agent templates');
  return offer;
}

/**
 * Hands an item to a template's agent: the offer is read again, so only a
 * template the catalog lets the person see now is taken, and the item is
 * delegated to its agent through the one write every delegation takes.
 */
export async function handTo(ctx: AppContext, p: Principal, ref: string, name: string, key: string | undefined): Promise<WriteAnswer & { readonly template: string }> {
  const found = await findItem(ctx, p, ref);
  const offer = await offerFor(ctx, p, found.item);
  if (!offer) throw new HttpError(404, 'this hub reads no catalog, so it offers no agent templates');
  if (offer.error) throw new HttpError(502, `The catalog did not answer: ${offer.error}`);
  if (!offer.mayHand) throw new HttpError(403, `only ${found.item.key}'s owner hands it to an agent`);
  const template = offer.templates.find((t) => t.name === name);
  if (!template) throw new HttpError(404, `no agent template ${name} is offered to you on ${found.item.key}; ${offer.templates.length ? `it offers ${offer.templates.map((t) => t.name).join(', ')}` : 'it offers none'}`);
  const r = await put(ctx, p, { item: found.item.key, delegate: template.agentId }, key);
  ctx.log.info('catalog.templates.handed', { item: found.item.key, template: template.name, agent: template.agentId, status: r.status });
  return { ...r, template: template.name };
}
