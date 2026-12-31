/**
 * The Orrery action that fulfils a type of request (VAN-3163 point 6). The
 * kind says only that its type is fulfilled by an action; which one is an
 * `on` entry of the action in Orrery, which names the kind and the type.
 * The kind's page reads it there and writes it there, and the hub keeps no
 * copy. One action is bound to a type at a time: with none or several the
 * hub cannot know what to start, so an accept is refused.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import { HttpError, forbidden } from '../http.ts';
import { catalogCall } from '../catalog/ask.ts';
import { CatalogInputSchema } from '../catalog/form.ts';
import { catalogAsk, type CatalogAsk } from '../catalog/setting.ts';
import { leads } from '../leads.ts';
import { personOf } from '../standards/steward.ts';
import { isOwner } from '../tracking/owner.ts';
import { typeNamed, typeTitle, type RequestType } from '../tracking/request-types.ts';
import { typeOwner } from '../tracking/request-filing.ts';
import type { KindDef, KindRow } from '../tracking/kinds.ts';
import { orreryActions } from '../widgets/orrery-actions.ts';
import { ACCEPTED, type RequestTypes, type TypeAction } from './type-actions-shape.ts';

const OnSchema = z.object({ event: z.string(), where: z.record(z.string(), z.string()).optional(), as: z.string() });
type On = z.output<typeof OnSchema>;
const ListedSchema = z.object({ actions: z.array(z.object({ id: z.string(), title: z.string(), on: z.array(OnSchema).default([]) }).loose()) }).loose();
const ViewSchema = z.object({ id: z.string(), title: z.string(), blueprint: z.union([z.string(), z.array(z.string())]).nullish(), inputs: z.record(z.string(), CatalogInputSchema).default({}) }).loose();

/** An action as one person may run it: its title and what it asks for. */
export type ActionView = z.output<typeof ViewSchema>;

interface Bound extends TypeAction {
  /** Its entries that name the type, as Orrery keeps them: what taking the binding away sends back. */
  readonly entries: readonly On[];
}

/** What the hub itself gives an action, beside the request's labels: its key, the accept's own id, and its kind. */
export const GIVEN = ['item', 'event', 'kind'] as const;

/** An action's input and a label name one thing whether it is written with a dash or an underscore. */
export const inputName = (n: string): string => n.replaceAll('-', '_');

/** What went wrong with a call to Orrery, in words. */
export const orrerySaid = (err: unknown): string => ((err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message);

const pageOf = (setting: CatalogAsk, id: string): { href: string } | Record<string, never> => (setting.web ? { href: `${setting.web}/actions/${encodeURIComponent(id)}` } : {});

/** Every action bound to a type of this kind, by the type's name, read from Orrery now. */
async function boundIn(ctx: AppContext, orgId: string, setting: CatalogAsk, kind: string): Promise<Map<string, Bound[]>> {
  const listed = ListedSchema.parse(await catalogCall(ctx, orgId, setting, 'GET', `/v1/actions?on=${encodeURIComponent(ACCEPTED)}`));
  const out = new Map<string, Bound[]>();
  for (const a of listed.actions) {
    const mine = a.on.filter((o) => o.event === ACCEPTED && o.where?.['kind'] === kind);
    for (const type of new Set(mine.flatMap((o) => o.where?.['type'] ?? []))) {
      out.set(type, [...(out.get(type) ?? []), { id: a.id, title: a.title, ...pageOf(setting, a.id), entries: mine.filter((o) => o.where?.['type'] === type) }]);
    }
  }
  return out;
}

/** The actions bound to one type. */
export const boundTo = async (ctx: AppContext, orgId: string, setting: CatalogAsk, kind: string, type: string): Promise<readonly TypeAction[]> => (await boundIn(ctx, orgId, setting, kind)).get(type) ?? [];

/** The action as this person may run it; refused in plain words when Orrery does not show it to them. */
export async function actionFor(ctx: AppContext, orgId: string, setting: CatalogAsk, action: Pick<TypeAction, 'id' | 'title'>, person: string): Promise<ActionView> {
  try {
    return ViewSchema.parse(await catalogCall(ctx, orgId, setting, 'GET', `/v1/actions/${encodeURIComponent(action.id)}?for=${encodeURIComponent(person)}`));
  } catch (err) {
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) throw forbidden(`Orrery does not let you run ${action.title}`);
    throw err;
  }
}

/** Whether the person may choose a type's action: they own the type, or lead its space. */
const mayChoose = async (ctx: AppContext, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'slug' | 'owner_user_id'>, def: KindDef, type: string): Promise<boolean> => isOwner((await typeOwner(ctx.db, p.orgId, def, { type })) ?? null, p) || (await leads(ctx.db, p, ws));

/** The types of a kind that an action fulfils, each with the action bound to it, for its page; undefined for a kind with none. */
export async function requestTypes(ctx: AppContext, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'slug' | 'owner_user_id'>, kind: Pick<KindRow, 'address' | 'definition'>): Promise<RequestTypes | undefined> {
  const def = kind.definition;
  const mine = (def.types ?? []).filter((t) => t.fulfilledBy === 'action');
  if (!mine.length) return undefined;
  const row = async (t: RequestType, bound: readonly Bound[]) => ({ name: t.name, title: typeTitle(t), ...(t.hint ? { hint: t.hint } : {}), ...(t.owner ? { owner: t.owner } : {}), bound: bound.map(({ entries: _, ...a }) => a), edits: await mayChoose(ctx, p, ws, def, t.name) });
  const rows = (bound: ReadonlyMap<string, readonly Bound[]>) => Promise.all(mine.map((t) => row(t, bound.get(t.name) ?? [])));
  const setting = catalogAsk(ctx.config);
  if (!setting) return { address: kind.address, types: await rows(new Map()), offered: [], error: 'this hub reads no Orrery catalog, so no action can be bound' };
  try {
    const types = await rows(await boundIn(ctx, p.orgId, setting, kind.address));
    return { address: kind.address, types, offered: types.some((t) => t.edits) ? await orreryActions(ctx, p) : [] };
  } catch (err) {
    ctx.log.warn('flow.types.unread', { kind: kind.address, error: orrerySaid(err) });
    return { address: kind.address, types: await rows(new Map()), offered: [], error: orrerySaid(err) };
  }
}

/** Refuses an action no accepted request could start: it runs on a thing in the catalog, or it needs an input no request carries. */
function refuseUnfit(view: ActionView, def: KindDef): void {
  if (Array.isArray(view.blueprint) ? view.blueprint.length : view.blueprint) throw new HttpError(422, `${view.title} runs on one thing in Orrery, and a request names none; pick an action that asks for what it works on as an input`);
  const has = new Set([...GIVEN, ...def.labels.map((l) => inputName(l.name))]);
  const lacks = Object.entries(view.inputs).filter(([name, i]) => i.required && i.value === undefined && i.default === undefined && !has.has(inputName(name))).map(([name]) => name);
  if (lacks.length) throw new HttpError(422, `${view.title} needs ${lacks.join(', ')}, and no request of this kind carries ${lacks.length === 1 ? 'it' : 'them'}; add a label named ${lacks.map((l) => l.replaceAll('_', '-')).join(', ')} to the kind, or pick another action`);
}

/** Binds a type to one action in Orrery, or to none: the new entry is written before the old one is taken away, so a refusal leaves the type as it was. */
export async function bindType(ctx: AppContext, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'slug' | 'owner_user_id'>, kind: Pick<KindRow, 'address' | 'definition'>, type: string, actionId: string | null): Promise<string> {
  const def = kind.definition;
  const t = typeNamed(def, type);
  if (!t) throw new HttpError(422, `${def.name} has no type ${type}; its types: ${(def.types ?? []).map((x) => x.name).join(', ')}`);
  if (t.fulfilledBy !== 'action') throw new HttpError(422, `${typeTitle(t)} is not fulfilled by an action; add fulfilled_by: action to the type in the kind's document first (guide#types-of-request)`);
  if (!(await mayChoose(ctx, p, ws, def, type))) throw forbidden(`only the owner of ${typeTitle(t)} and the leads of ${ws.slug} choose its action`);
  const setting = catalogAsk(ctx.config);
  if (!setting) throw new HttpError(409, 'this hub reads no Orrery catalog, so no action can be bound (CATALOG_ASK)');
  const bound = (await boundIn(ctx, p.orgId, setting, kind.address)).get(type) ?? [];
  const old = bound.filter((a) => a.id !== actionId);
  const at = (id: string): string => `/v1/actions/${encodeURIComponent(id)}/on`;
  let title: string | undefined;
  let undo: (() => Promise<unknown>) | undefined;
  if (actionId !== null) {
    const person = await personOf(ctx.db, p);
    const view = await actionFor(ctx, p.orgId, setting, { id: actionId, title: actionId }, person);
    refuseUnfit(view, def);
    title = view.title;
    if (!bound.some((a) => a.id === actionId)) {
      const entry: On = { event: ACCEPTED, where: { kind: kind.address, type }, as: person };
      await catalogCall(ctx, p.orgId, setting, 'POST', at(actionId), entry);
      undo = () => catalogCall(ctx, p.orgId, setting, 'DELETE', at(actionId), entry);
    }
  }
  try {
    for (const a of old) for (const entry of a.entries) await catalogCall(ctx, p.orgId, setting, 'DELETE', at(a.id), entry);
  } catch (err) {
    await undo?.().catch((e: unknown) => ctx.log.warn('flow.type.unbound-half', { kind: kind.address, type, action: actionId, error: orrerySaid(e) }));
    throw err;
  }
  ctx.log.info('flow.type.bound', { kind: kind.address, type, action: actionId, took: old.map((a) => a.id), by: p.userId });
  return title ? `Accepting a request of type ${typeTitle(t)} now starts ${title}` : `No action is bound to ${typeTitle(t)} now, so its requests cannot be accepted until one is`;
}
