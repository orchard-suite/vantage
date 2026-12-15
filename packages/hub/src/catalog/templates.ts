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
import { kindIds } from '../tracking/kinds.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { scopeReaches, type TokenScope } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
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
      .object({ version: z.number().nullish(), owner: text, discipline: text, model: text, offered: text, tested: text, runs: text })
      .loose()
      .default({ version: null, owner: null, discipline: null, model: null, offered: null, tested: null, runs: null }),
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

type Entity = z.infer<typeof EntitySchema>;

/** A template whose tools the hub's own agent calls, with no agent of its own. */
const LIVE = 'live';

/** Every template the catalog lists. */
async function listed_(ctx: AppContext, p: Principal, setting: NonNullable<ReturnType<typeof catalogAsk>>): Promise<Entity[]> {
  return ListSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=version,owner,discipline,model,offered,tested,runs&limit=${ROWS}`)).entities;
}

/** The templates of these the catalog lets the person see: one held for vetting is seen by its vetting audience alone (ORY-2005). */
async function seenBy(ctx: AppContext, p: Principal, setting: NonNullable<ReturnType<typeof catalogAsk>>, entities: readonly Entity[]): Promise<Entity[]> {
  const person = await personOf(ctx.db, p);
  const seen = await Promise.all(entities.map(async (e) => LetsInSchema.parse(await catalogCall(ctx, p.orgId, setting, 'POST', '/v1/access/lets-in', { address: person, entity: `${TEMPLATE_BLUEPRINT}:${e.key}` })).letsIn));
  return entities.filter((_, n) => seen[n]);
}

/** A template as a person picks it. */
export type Usable = Omit<Template, 'agentId'>;

const usable = (e: Entity): Usable => ({ name: e.key, title: e.title?.trim() || e.key, discipline: e.fields.discipline, version: e.fields.version ?? null, owner: e.fields.owner, model: e.fields.model, tested: e.fields.tested });

/** What a person may start a conversation on, with the reason the catalog did not answer when it did not. */
export interface Usables {
  readonly templates: readonly Usable[];
  readonly error?: string;
}

/**
 * Every template the person may start a conversation on (ORC-0077 point
 * 10): any the catalog lets them see, on any item. A conversation runs as
 * its person, so it needs no agent of the template's here. A live template
 * is left out: its tools are called by the hub's own agent, and it has no
 * agent of its own to run a conversation. Undefined when the hub reads no
 * catalog.
 */
export async function usableTemplates(ctx: AppContext, p: Principal): Promise<Usables | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const started = Date.now();
  try {
    const templates = (await seenBy(ctx, p, setting, (await listed_(ctx, p, setting)).filter((e) => e.fields.runs !== LIVE))).map(usable).sort((a, b) => a.title.localeCompare(b.title));
    ctx.log.info('catalog.templates.usable', { usable: templates.length, ms: Date.now() - started });
    return { templates };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'the catalog did not answer in time' : (err as Error).message;
    ctx.log.warn('catalog.templates.failed', { error, ms: Date.now() - started });
    return { templates: [], error };
  }
}

/** The template by this name the person may use, as the catalog says now (ORC-0077 point 13): what lets a conversation run on the shared host. A refusal says why. */
export async function heldTemplate(ctx: AppContext, p: Principal, name: string): Promise<Usable> {
  const usable = await usableTemplates(ctx, p);
  if (!usable) throw badRequest('this hub reads no catalog, so it runs no agent template');
  if (usable.error) throw new HttpError(502, `the catalog did not answer for the agent templates: ${usable.error}`);
  const t = usable.templates.find((x) => x.name === name);
  if (!t) throw forbidden(`${name} is not an agent template you may use`);
  return t;
}

/** The kinds a template's `offered` field names, as the runtime writes it: kind names joined by commas, each an address or a code that was a kind's prefix. */
export function offeredKinds(offered: string | null): readonly string[] {
  return (offered ?? '').split(',').map((k) => k.trim()).filter(Boolean);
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
    const listed = await listed_(ctx, p, setting);
    const offers = new Map<string, boolean>();
    for (const e of listed) offers.set(e.key, (await kindIds(ctx.db, p.orgId, offeredKinds(e.fields.offered))).includes(item.kindId));
    const onKind = listed.filter((e) => offers.get(e.key));
    const agents = await templateAgents(ctx, p.orgId, onKind.map((e) => e.key));
    const reachable = onKind.filter((e) => agents.get(e.key)?.scopes.some((s) => scopeReaches(s, item.workspaceId)));
    const templates = (await seenBy(ctx, p, setting, reachable))
      .map((e): Template => ({ ...usable(e), agentId: agents.get(e.key)!.id }))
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
  return handOver(ctx, p, found.item, offer, name, key);
}

/** The hand-over itself, from an offer just read. */
async function handOver(ctx: AppContext, p: Principal, item: ItemState, offer: Offer, name: string, key: string | undefined): Promise<WriteAnswer & { readonly template: string }> {
  if (!offer.mayHand) throw new HttpError(403, `only ${item.key}'s owner hands it to an agent`);
  const template = offer.templates.find((t) => t.name === name);
  if (!template) throw new HttpError(404, `no agent template ${name} is offered to you on ${item.key}; ${offer.templates.length ? `it offers ${offer.templates.map((t) => t.name).join(', ')}` : 'it offers none'}`);
  const r = await put(ctx, p, { item: item.key, delegate: template.agentId }, key);
  ctx.log.info('catalog.templates.handed', { item: item.key, template: template.name, agent: template.agentId, status: r.status });
  return { ...r, template: template.name };
}

/**
 * Delegates an item to the agent a name means: a template offered on it,
 * by the template's name, else an agent by its id or by its name among the
 * person's own. So a tool call hands an item over the way the item's page
 * does.
 */
export async function delegateTo(ctx: AppContext, p: Principal, ref: string, to: string, key: string | undefined): Promise<WriteAnswer> {
  if (to.startsWith('agt_') || !catalogAsk(ctx.config)) return put(ctx, p, { item: ref, delegate: to }, key);
  const found = await findItem(ctx, p, ref);
  const offer = await offerFor(ctx, p, found.item);
  if (offer?.templates.some((t) => t.name === to)) return handOver(ctx, p, found.item, offer, to, key);
  try {
    return await put(ctx, p, { item: found.item.key, delegate: to }, key);
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) throw new HttpError(offer?.error ? 502 : 400, `${err.message}. ${offer?.error ? `The catalog did not answer for its agent templates: ${offer.error}` : `${found.item.key} offers you ${offer?.templates.length ? `the agent templates ${offer.templates.map((t) => t.name).join(', ')}` : 'no agent template'}`}`);
    throw err;
  }
}

/** The templates an item offers its reader, as `<KEY>#templates` reads them, with the action that hands it to one. */
export async function templatesText(ctx: AppContext, p: Principal, ref: string): Promise<string> {
  const found = await findItem(ctx, p, ref);
  const key = found.item.key;
  const any = `{"item": "${key}", "delegate": true} hands it to any agent acting for its owner`;
  const offer = await offerFor(ctx, p, found.item);
  if (!offer) return `${key} agent templates: none, this hub reads no catalog\n${any}`;
  if (offer.error) return `${key} agent templates: the catalog did not answer (${offer.error}); read again\n${any}`;
  if (!offer.templates.length) return `${key} agent templates: none is offered to you on its kind\n${any}`;
  const rows = offer.templates.map((t) => `  ${t.name}  ${t.title}${t.discipline ? `  ${t.discipline}` : ''}${t.model ? `  ${t.model}` : ''}${t.version !== null ? `  v${t.version}` : ''}${t.tested ? `  tests ${t.tested}` : ''}`);
  const how = offer.mayHand ? `hand it to one: {"item": "${key}", "delegate": "<name>"}; its runtime hears of it and starts a run` : `only ${key}'s owner hands it to one`;
  return [`${key} agent templates: ${offer.templates.length} offered to you`, ...rows, how].join('\n');
}
