/**
 * The estate's agent templates (ORC-0060). Each is an entry of the
 * catalog's `agent_template` blueprint, which the runtime that runs it
 * writes, and a named agent here that signs in with a token of its own
 * (GRF-5009). The hub reads them through its catalog setting (CATALOG_ASK)
 * and offers a person only those the catalog lets them see: a template held
 * for vetting is seen by its vetting audience alone (ORY-2005), so the hub
 * keeps no list of its own. Any item may run on any template its person
 * may use (ORC-0077 point 10): Start runs it as a conversation there.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { personOf } from '../standards/steward.ts';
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
      .object({ version: z.number().nullish(), owner: text, discipline: text, model: text, tested: text, runs: text })
      .loose()
      .default({ version: null, owner: null, discipline: null, model: null, tested: null, runs: null }),
  })
  .loose();
const ListSchema = z.object({ entities: z.array(EntitySchema).default([]) }).loose();
const LetsInSchema = z.object({ letsIn: z.boolean() }).loose();

type Entity = z.infer<typeof EntitySchema>;

/** A template whose tools the hub's own agent calls, with no agent of its own. */
const LIVE = 'live';

/** Every template the catalog lists. */
async function listed_(ctx: AppContext, p: Principal, setting: NonNullable<ReturnType<typeof catalogAsk>>): Promise<Entity[]> {
  return ListSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/entities?blueprint=${TEMPLATE_BLUEPRINT}&fields=version,owner,discipline,model,tested,runs&limit=${ROWS}`)).entities;
}

/** The templates of these the catalog lets the person see: one held for vetting is seen by its vetting audience alone (ORY-2005). */
async function seenBy(ctx: AppContext, p: Principal, setting: NonNullable<ReturnType<typeof catalogAsk>>, entities: readonly Entity[]): Promise<Entity[]> {
  const person = await personOf(ctx.db, p);
  const seen = await Promise.all(entities.map(async (e) => LetsInSchema.parse(await catalogCall(ctx, p.orgId, setting, 'POST', '/v1/access/lets-in', { address: person, entity: `${TEMPLATE_BLUEPRINT}:${e.key}` })).letsIn));
  return entities.filter((_, n) => seen[n]);
}

/** A template as a person picks it. */
export interface Usable {
  /** Its name, the catalog's key. */
  readonly name: string;
  readonly title: string;
  readonly discipline: string | null;
  readonly version: number | null;
  /** Who answers for it, by sign-in. */
  readonly owner: string | null;
  readonly model: string | null;
  /** Whether this version's tests passed; until they do it serves only its first group. */
  readonly tested: string | null;
}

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
