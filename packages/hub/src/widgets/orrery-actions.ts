/**
 * Orrery's self-service actions on a dashboard (VAN-5058 point 8): one
 * action a person pinned, or the list of every action they may run, read
 * for them through the catalog's `for=`, never with the hub's own reach. A
 * run is asked in their name, and Orrery judges it as if they asked there.
 * The hub draws an action's form when it draws every input (`form.ts`);
 * any other opens its form in Orrery.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { catalogAsk, type CatalogAsk } from '../catalog/setting.ts';
import { askRun, catalogCall, type Acted } from '../catalog/ask.ts';
import { CatalogInputSchema, formOf } from '../catalog/form.ts';
import { personOf } from '../standards/steward.ts';
import type { ActionForm, OrreryAction, OrreryActions, Unread } from '../web/today-model.ts';
import type { WidgetSize } from './kinds.ts';

/** How many actions each size of the list shows; the large one shows every one. */
export const ACTION_ROWS: Readonly<Partial<Record<WidgetSize, number>>> = { m: 6 };
/** The most things an action's form offers to run it on; past it, the form opens in Orrery, which searches them. */
const TARGETS = 50;

const LastRunSchema = z.object({ id: z.string(), state: z.string(), at: z.string() }).nullish();
const SummarySchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullish(),
    group: z.string().nullish(),
    home: z.object({ id: z.string(), title: z.string() }).loose().nullish(),
    lastRun: LastRunSchema,
  })
  .loose();
const ViewSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullish(),
    blueprint: z.union([z.string(), z.array(z.string())]).nullish(),
    inputs: z.record(z.string(), CatalogInputSchema).default({}),
    approval: z.boolean().nullish(),
    confirm: z.boolean().nullish(),
    canRun: z.boolean().nullish(),
    form: z.boolean().nullish(),
  })
  .loose();
const TargetsSchema = z.object({ entities: z.array(z.object({ blueprint: z.string(), key: z.string(), title: z.string().nullish() }).loose()), total: z.number().optional() }).loose();

/** One action as Orrery shows it to a person: its questions, what it runs on, and whether they may run it. */
export type ActionView = z.output<typeof ViewSchema>;
type Summary = z.output<typeof SummarySchema>;

const web = (setting: CatalogAsk, path: string): { href: string } | Record<string, never> => (setting.web ? { href: `${setting.web}${path}` } : {});

function actionOf(setting: CatalogAsk, a: Summary): OrreryAction {
  const group = a.home?.title ?? a.group ?? undefined;
  return {
    id: a.id,
    title: a.title,
    ...(a.description ? { description: a.description } : {}),
    ...(group ? { group } : {}),
    ...(a.lastRun ? { last: { state: a.lastRun.state, at: a.lastRun.at, ...web(setting, `/actions/runs/${encodeURIComponent(a.lastRun.id)}`) } } : {}),
    ...web(setting, `/actions/${encodeURIComponent(a.id)}`),
  };
}

/** The catalog, and the person the reader is to it; undefined where the hub reads no catalog. */
async function asked(ctx: AppContext, p: Principal): Promise<{ readonly setting: CatalogAsk; readonly as: string } | undefined> {
  const setting = catalogAsk(ctx.config);
  return setting ? { setting, as: await personOf(ctx.db, p) } : undefined;
}

async function listFor(ctx: AppContext, p: Principal, setting: CatalogAsk, person: string): Promise<OrreryAction[]> {
  const got = z.object({ actions: z.array(SummarySchema) }).parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/actions?for=${encodeURIComponent(person)}`));
  const all = got.actions.map((a) => actionOf(setting, a));
  // Each section's actions together, the sections in the order Orrery first lists them, as its own page groups them.
  const order = [...new Set(all.map((a) => a.group ?? ''))];
  return all.toSorted((a, b) => order.indexOf(a.group ?? '') - order.indexOf(b.group ?? ''));
}

const failed = (err: unknown): string => ((err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message);

/** The actions the reader may run, as Orrery lists them for them, for the gallery to pick one from; none where the hub reads no catalog. */
export async function orreryActions(ctx: AppContext, p: Principal): Promise<{ readonly id: string; readonly title: string }[]> {
  const a = await asked(ctx, p);
  return a ? (await listFor(ctx, p, a.setting, a.as)).map((x) => ({ id: x.id, title: x.group ? `${x.title} (${x.group})` : x.title })) : [];
}

/** The list widget: the actions the reader may run, the first of them at the medium size, every one at the large. */
export async function pinnedActions(ctx: AppContext, p: Principal, size: WidgetSize): Promise<OrreryActions | Unread> {
  const a = await asked(ctx, p);
  if (!a) return { missing: 'this hub reads no Orrery catalog' };
  try {
    const all = await listFor(ctx, p, a.setting, a.as);
    const cap = ACTION_ROWS[size];
    return { actions: cap ? all.slice(0, cap) : all, total: all.length, ...web(a.setting, '/actions') };
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return { missing: failed(err) };
    ctx.log.warn('widget.actions.failed', { error: failed(err) });
    throw err;
  }
}

/** One pinned action, as the reader may run it now. */
export async function pinnedAction(ctx: AppContext, p: Principal, id: string): Promise<OrreryAction | Unread> {
  const a = await asked(ctx, p);
  if (!a) return { missing: 'this hub reads no Orrery catalog' };
  try {
    const one = (await listFor(ctx, p, a.setting, a.as)).find((x) => x.id === id);
    return one ?? { missing: `${id} is not an action you may run in Orrery` };
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) return { missing: failed(err) };
    ctx.log.warn('widget.action.failed', { action: id, error: failed(err) });
    throw err;
  }
}

/** One action as the reader may run it, and where its pages open; undefined where Orrery knows no such action for them. */
export async function actionAsked(ctx: AppContext, p: Principal, id: string): Promise<ActionView | undefined> {
  const a = await asked(ctx, p);
  if (!a) throw new HttpError(404, 'this hub reads no Orrery catalog');
  try {
    return ViewSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/actions/${encodeURIComponent(id)}?for=${encodeURIComponent(a.as)}`));
  } catch (err) {
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
    throw err;
  }
}

/** The form the reader runs an action with: its fields when the hub draws them all, and the things they may run it on. */
export async function actionForm(ctx: AppContext, p: Principal, id: string): Promise<ActionForm> {
  const a = await asked(ctx, p);
  if (!a) throw new HttpError(404, 'this hub reads no Orrery catalog');
  const as = `for=${encodeURIComponent(a.as)}`;
  const v = ViewSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/actions/${encodeURIComponent(id)}?${as}`));
  const fields = formOf(v.inputs);
  const runsOn = Array.isArray(v.blueprint) ? v.blueprint.length > 0 : !!v.blueprint;
  const t = runsOn ? TargetsSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/actions/${encodeURIComponent(id)}/targets?${as}&limit=${TARGETS}`)) : undefined;
  // Too many things to offer in one list: Orrery's form searches them.
  const drawn = fields && (!t || (t.total ?? t.entities.length) <= TARGETS);
  return {
    id: v.id,
    title: v.title,
    ...(v.description ? { description: v.description } : {}),
    ...(drawn ? { fields } : {}),
    ...(drawn && t ? { targets: t.entities.map((e) => ({ id: `${e.blueprint}:${e.key}`, title: e.title ?? e.key })) } : {}),
    approval: v.approval === true,
    confirm: v.confirm === true,
    ...web(a.setting, `/actions/${encodeURIComponent(v.id)}`),
  };
}

/** Runs an action in the reader's name: Orrery judges it as if they asked there, and the run names them as who asked. */
export async function runAction(ctx: AppContext, p: Principal, id: string, ask: { readonly target?: string | undefined; readonly inputs: Record<string, unknown> }): Promise<Acted & { readonly run?: string }> {
  const a = await asked(ctx, p);
  if (!a) throw new HttpError(404, 'this hub reads no Orrery catalog');
  const v = ViewSchema.parse(await catalogCall(ctx, p.orgId, a.setting, 'GET', `/v1/actions/${encodeURIComponent(id)}?for=${encodeURIComponent(a.as)}`));
  const at = ask.target?.indexOf(':') ?? -1;
  const entity = ask.target && at > 0 ? { blueprint: ask.target.slice(0, at), key: ask.target.slice(at + 1) } : undefined;
  const acted = await askRun(ctx, p.orgId, a.setting, v, { ...(entity ? { entity } : {}), inputs: ask.inputs, for: a.as });
  ctx.log.info('widget.action.ran', { action: v.id, run: acted.run, state: acted.state });
  const runPage = web(a.setting, `/actions/runs/${encodeURIComponent(acted.run)}`);
  return { ...acted, ...(acted.link ? {} : 'href' in runPage ? { link: runPage.href } : {}) };
}
