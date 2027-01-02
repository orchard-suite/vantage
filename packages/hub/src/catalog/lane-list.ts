/**
 * A list in the catalog that holds a lane (VAN-3163 point 1), read when a
 * mail comes: which things of it have a contact at this address. The hub
 * asks as itself, since the sender has no account anywhere, and keeps none
 * of the answer but the link a request gets. A person who picks a thing of
 * the list, or ties an address to one, is asked for as themselves.
 *
 * The catalog compares a value as it is written, so it is asked which
 * contacts' addresses contain this one in any case, and the exact one is
 * settled here.
 */
import type { Lane, LaneList } from '@vantage/model';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { normalAddress } from '../auth/address.ts';
import { actionFor, inputName, orrerySaid } from '../flow/type-actions.ts';
import { HttpError, badRequest } from '../http.ts';
import { personOf } from '../standards/steward.ts';
import type { ThingRef } from '../tracking/thing-ref.ts';
import { readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { askRun, catalogCall, type Acted } from './ask.ts';
import { reachesOne, rowsOf, type Clause } from './rows.ts';
import { catalogAsk, type CatalogAsk } from './setting.ts';

/** How long one read of a list waits: a person's mail waits behind it, and no page does. */
const WAIT_MS = 10_000;
/** The most things one request is tied to, where an address is a contact of several. */
const THINGS_MAX = 5;
/** How many things a search of the list offers. */
const OFFERED = 20;

/** A lane a list in the catalog holds. */
export type ListedLane = Lane & { readonly catalog: LaneList };

/** The lanes of a space that lists in the catalog hold, in their order. */
export const listedLanes = (lanes: readonly Lane[]): readonly ListedLane[] => lanes.filter((l): l is ListedLane => l.catalog !== undefined);

/** The things of a list that have a contact at an address, and the lane it holds. */
export interface Listing {
  readonly lane: string;
  readonly things: readonly ThingRef[];
}

/** Why the catalog gave no answer, which is never the same as an answer of none. */
export class NoAnswer extends Error {}

const clausesOf = (l: LaneList): Clause[] => (l.filter ?? []).map((c) => ({ field: c.field, op: c.op, value: c.value }));

/** The list's things with a contact that meets `where`, over each relation on the way to it. */
const withContact = (path: string, where: readonly Clause[]): Clause => path.split('.').reduceRight<readonly Clause[]>((inner, hop) => [reachesOne(hop, inner)], where)[0]!;

const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : []);

async function onList(call: Parameters<typeof rowsOf>[0], l: LaneList, address: string): Promise<ThingRef[]> {
  const rows = await rowsOf(call, l.kind, [...clausesOf(l), withContact(l.contacts, [{ field: l.address, op: 'contains', value: address }])], ['$key', `r:${l.contacts}@${l.address}`]);
  return rows.flatMap(([key, at]) => (typeof key === 'string' && strings(at).some((a) => normalAddress(a) === address) ? [{ kind: l.kind, key }] : [])).slice(0, THINGS_MAX);
}

/** The first of these lanes whose list has a contact at an address; undefined when none has. Throws `NoAnswer` when the catalog did not say. */
export async function listingOf(ctx: AppContext, orgId: string, lanes: readonly ListedLane[], address: string): Promise<Listing | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) throw new NoAnswer('this hub reads no catalog');
  try {
    for (const l of lanes) {
      const things = await onList((method, path, body) => catalogCall(ctx, orgId, setting, method, path, body, WAIT_MS), l.catalog, address);
      if (things.length) return { lane: l.name, things };
    }
    return undefined;
  } catch (err) {
    throw new NoAnswer(orrerySaid(err));
  }
}

/** What the catalog lacks or refuses, in words; a catalog that did not answer is never taken for a no. */
const unread = (err: unknown): HttpError => new HttpError(502, `The catalog did not answer, so this could not be done: ${orrerySaid(err)}. Try again in a minute.`);

/** A thing of a list, as a person who may see it picks it. */
export interface ListThing {
  readonly lane: string;
  readonly kind: string;
  readonly key: string;
  readonly title: string;
}

/** The things of these lanes' lists whose names hold every word of `q`, as the person may see them in the catalog. */
export async function thingsOn(ctx: AppContext, p: Principal, lanes: readonly ListedLane[], q: string): Promise<ListThing[]> {
  const r = await readerFor(ctx, p);
  if (!r) return [];
  const words = q.trim().split(/\s+/).filter(Boolean);
  try {
    const found = await Promise.all(lanes.map(async (l) => (await rowsOf(r.call, l.catalog.kind, [...clausesOf(l.catalog), ...words.map((value): Clause => ({ field: '$title', op: 'contains', value }))], ['$key', 'title'], OFFERED)).flatMap(([key, title]) => (typeof key === 'string' ? [{ lane: l.name, kind: l.catalog.kind, key, title: typeof title === 'string' && title ? title : key }] : []))));
    return found.flat().sort((a, b) => a.title.localeCompare(b.title)).slice(0, OFFERED);
  } catch (err) {
    throw unread(err);
  }
}

/** Whether a list holds a thing now, as the person may see it. */
export async function holdsThing(ctx: AppContext, p: Principal, l: ListedLane, key: string): Promise<boolean> {
  const r = await readerFor(ctx, p);
  if (!r) return false;
  try {
    return (await rowsOf(r.call, l.catalog.kind, [...clausesOf(l.catalog), { field: '$key', op: 'eq', value: key }], ['$key'], 1)).length > 0;
  } catch (err) {
    throw unread(err);
  }
}

/** The action's input that takes the address: the one named as the contact's own field is. */
const addressInput = (view: Awaited<ReturnType<typeof actionFor>>, l: LaneList): string | undefined => Object.keys(view.inputs).find((k) => inputName(k) === inputName(l.address));

async function adder(ctx: AppContext, p: Principal, setting: CatalogAsk, l: LaneList): Promise<{ readonly person: string; readonly title: string; readonly input: string }> {
  const person = await personOf(ctx.db, p);
  const view = await actionFor(ctx, p.orgId, setting, { id: l.add, title: l.add }, person);
  const on = [view.blueprint ?? []].flat();
  if (!on.includes(l.kind)) throw badRequest(`${view.title} does not run on ${l.kind}; name the action that adds a contact to one`);
  const input = addressInput(view, l);
  if (!input) throw badRequest(`${view.title} takes no ${l.address}; the action that adds a contact takes the address as an input of that name`);
  return { person, title: view.title, input };
}

/** Adds an address to a thing's contacts by running the list's own action in the person's name; asked again with the same `event`, it is the same run. */
export async function addContact(ctx: AppContext, p: Principal, l: LaneList, key: string, address: string, event: string): Promise<Acted & { readonly run: string }> {
  const setting = catalogAsk(ctx.config);
  if (!setting) throw badRequest('this hub reads no catalog');
  try {
    const a = await adder(ctx, p, setting, l);
    return await askRun(ctx, p.orgId, setting, { id: l.add, title: a.title }, { entity: { blueprint: l.kind, key }, inputs: { [a.input]: address }, for: a.person, event }, undefined, WAIT_MS);
  } catch (err) {
    if (err instanceof HttpError && err.status < 500) throw err;
    throw unread(err);
  }
}

const ShapeSchema = z.object({ title: z.string(), fields: z.record(z.string(), z.unknown()).default({}), relations: z.record(z.string(), z.object({ target: z.string() }).loose()).default({}) }).loose();

/** Follows a list's way to its contacts through the catalog's own model, and refuses a step or a field that is not there: the catalog would answer that nobody is on the list. */
async function checkWay(r: Reader, l: LaneList): Promise<void> {
  const shape = async (id: string): Promise<z.output<typeof ShapeSchema>> => ShapeSchema.parse(await r.call('GET', `/v1/blueprints/${encodeURIComponent(id)}`));
  let at = await shape(l.kind);
  for (const f of l.filter ?? []) if (!f.field.startsWith('$') && !(f.field in at.fields)) throw badRequest(`${at.title} has no field ${f.field} in the catalog`);
  for (const hop of l.contacts.split('.')) {
    const from = /^<-(.+):([^:]+)$/.exec(hop);
    const next = from ? await shape(from[1]!) : undefined;
    if (from ? !(from[2]! in next!.relations) : !(hop in at.relations)) throw badRequest(`${at.title} has no relation ${hop} in the catalog`);
    at = next ?? (await shape(at.relations[hop]!.target));
  }
  if (!(l.address in at.fields)) throw badRequest(`${at.title} has no field ${l.address} in the catalog; name the one that holds its mail address`);
}

/** Checks that the lists new to a space's lanes can be read and added to, as the person who names them; a lane that did not change is not asked about, so a catalog that is down stops no other edit. */
export async function checkLists(ctx: AppContext, p: Principal, next: readonly Lane[], now: readonly Lane[]): Promise<void> {
  const same = new Set(listedLanes(now).map((l) => JSON.stringify(l.catalog)));
  const lists = listedLanes(next).filter((l) => !same.has(JSON.stringify(l.catalog)));
  if (!lists.length) return;
  const setting = catalogAsk(ctx.config);
  const r = await readerFor(ctx, p, WAIT_MS);
  if (!setting || !r) throw badRequest('this hub reads no catalog, so no list in one can hold a group');
  for (const { catalog: l } of lists) {
    try {
      await checkWay(r, l);
      await adder(ctx, p, setting, l);
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) throw badRequest(`the catalog shows you no kind ${l.kind}, or none its contacts are of`);
      if (err instanceof HttpError && err.status < 500) throw err;
      throw unread(err);
    }
  }
}
