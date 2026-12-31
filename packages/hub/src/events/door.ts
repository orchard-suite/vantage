/**
 * The event desk's door into the hub (VAN-3029): a module, or the estate's
 * forwarder from its broker, files a request by sending one CloudEvent.
 * The sender is checked before anything is filed (Orchard decision 1008,
 * point 4): it signs in as a module app an admin registered, its event's
 * source names that app and no other, and the app works the request kind
 * it files into. The event carries no authority of its own: the request
 * is filed by the app, for the asker it names, who must be a person of
 * the organization. The event may carry the request kind's labels, such
 * as what the request is about; the kind checks them as it checks any
 * put. The same event sent twice files one request.
 *
 * What it files comes from outside, typed by a person into an app, so it is
 * swept before anything reads it (VANW-1435, Orchard decision 1026): a
 * value shaped like a secret is cut out of the words before the request is
 * made, and a file waits apart until its own sweep (`file-sweep.ts`). The
 * item says which kind was kept out, and so does the answer, so the app can
 * tell the person to change it. An asker the hub has not met is a pending
 * person, known by the address the app gives.
 *
 * It takes the catalog's event that runs ended (ORC-1019), a hint too: the
 * hub reads each named run that an open item waits on (`catalog/runs.ts`).
 *
 * It also takes the catalog's event that what waits on some people changed
 * (VAN-5013). That one is a hint and carries nothing to file: the hub reads
 * the catalog again for each person it names who is a person of the hub
 * (Orchard decision 1008, point 3). Any registered app may send it. So may
 * it send a tracker's event that tickets changed: each live mirror of their
 * project reads them again from the tracker (VAN-3076), and nothing the
 * event says is placed. A forge's event that a repository was pushed to is
 * the same kind of hint: each git connector that reads the repository runs
 * now, and reads it again before anything is kept (`sources/forge-heard.ts`).
 * So is the estate's event that things changed: the hub looks again at each
 * open step whose check looks at one of them or watches it, and a step ends
 * only on what that look reads (`tracking/step-wake.ts`).
 *
 * Dispatch hands it what people send back, an answer to a notice and mail to
 * a space's address (`answers.ts`). Those speak for a person, so only the
 * one client an admin named as Dispatch's sends them.
 */
import { z } from 'zod';
import { CatalogThingSchema } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { appKindIds, requireApp } from '../tracking/apps.ts';
import { kindById, kindNamed } from '../tracking/kinds.ts';
import { isRequest } from '../tracking/risk.ts';
import { checkScope } from '../tracking/owner.ts';
import { put, type WriteAnswer } from '../tracking/write.ts';
import { LABEL_TEXT_MAX, TITLE_MAX } from '../tracking/state.ts';
import { parseCloudEvent } from './envelope.ts';
import { sha256 } from '../crypto.ts';
import { noteOn } from '../tracking/attach-write.ts';
import { holdFiles, sentFiles, SentFilesSchema } from './sent-files.ts';
import { sweeper } from './swept.ts';
import { MAIL_EVENT, REPLY_EVENT, takeAnswer, type AnswerTaken } from './answers.ts';
import { personVouched } from '../auth/people.ts';
import { hearWaits, WAITS_EVENT } from '../catalog/waits.ts';
import { hearRuns, RUNS_EVENT } from '../catalog/runs.ts';
import { hearTickets, TRACKER_EVENT } from '../sources/mirror-heard.ts';
import { FORGE_EVENT, hearPush } from '../sources/forge-heard.ts';
import { catalogThing, ENTITIES_EVENT, hearThings, THINGS_EVENT } from '../tracking/step-wake.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** A request an app files for a person. */
export const REQUEST_EVENT = 'vantage.request.filed';

/** The source an app's events name: `app:<client id>`, the app whose token sends them. */
export const appSource = (clientId: string): string => `app:${clientId}`;

const RequestData = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    body: z.string().max(20_000).optional(),
    scope: z.string().min(1).max(200),
    /** The person who asks, by their email: the one signed in to the app, as its server knows them. */
    asker: z.email(),
    /** The person they ask for, by their email, when it is not themselves (VAN-3155): they are its asker, and the item says who filed it. */
    for: z.email().optional(),
    /** How they asked, when it was not in the app that sends this: by mail. The item's page says it (VAN-5039). */
    by: z.literal('mail').optional(),
    /** The request kind to file into, by prefix; needed only when the app works more than one. */
    kind: z.string().min(1).max(12).optional(),
    /** Labels the request kind declares, checked as a put checks them. */
    labels: z.record(z.string().min(1).max(64), z.union([z.string().max(500), z.number()])).optional(),
    /** Files that go with it, such as a picture of the page. */
    files: SentFilesSchema.optional(),
  })
  .strict();

/** One request as the door files it: every word swept, and the kinds of secret that were cut out. */
function sweptWords(d: z.infer<typeof RequestData>): { readonly title: string; readonly body?: string; readonly labels?: Record<string, string | number>; readonly count: number; readonly kinds: readonly string[] } {
  const { take: m, cut } = sweeper();
  const title = m(d.title, TITLE_MAX);
  const body = d.body === undefined ? undefined : m(d.body);
  const labels = d.labels && Object.fromEntries(Object.entries(d.labels).map(([k, v]) => [k, typeof v === 'string' ? m(v, LABEL_TEXT_MAX) : v]));
  return { title, ...(body !== undefined ? { body } : {}), ...(labels ? { labels } : {}), ...cut() };
}

const WaitsData = z.object({ people: z.array(z.string().min(3).max(320)).min(1).max(1_000) }).strict();

const RunsData = z.object({ runs: z.array(z.string().min(1).max(100)).min(1).max(1_000) }).strict();

const ForgeData = z
  .object({
    /** The repository as host/owner/name, a GitLab project by its full path after the host. */
    repository: z.string().regex(/^[^/\s]+(\/[^/\s]+){2,}$/, 'host/owner/name').max(300),
    branch: z.string().min(1).max(250).optional(),
  })
  .strict();

/** The things that changed, each by the address its own system gives it: a secret's or a setting's URL, a page here. */
const ThingsData = z.object({ things: z.array(z.string().min(3).max(500)).min(1).max(1_000) }).strict();

/** The things the catalog keeps that changed, each by its kind and key. */
const EntitiesData = z.object({ entities: z.array(CatalogThingSchema).min(1).max(1_000) }).strict();

const TrackerData = z.object({ site: z.url().max(500), keys: z.array(z.string().min(3).max(100)).min(1).max(1_000) }).strict();

/** What an app hears of the request it sent: its key, the kinds of secret cut from its words, and how many files wait on their sweep. */
export interface FiledAnswer extends WriteAnswer {
  readonly secrets?: readonly string[];
  readonly files?: number;
}

/** What the door did with one event: a request filed, what it reads again, or what became of what a person sent back. */
export type DoorAnswer = AnswerTaken | { readonly event: 'filed'; readonly answer: FiledAnswer } | { readonly event: 'heard'; readonly people: number } | { readonly event: 'heard'; readonly runs: number } | { readonly event: 'heard'; readonly mirrors: number; readonly tickets: number } | { readonly event: 'heard'; readonly connectors: number } | { readonly event: 'heard'; readonly steps: number; readonly found: number; readonly kept: number };

/** Takes one event after checking its sender: files the request it carries, or reads again what waits on the people it names. */
export async function takeEvent(ctx: AppContext, p: Principal, raw: unknown): Promise<DoorAnswer> {
  if (!p.module) throw forbidden('the event door takes events from a module app or the estate\'s forwarder, signed in as itself; a person files a request with a put');
  const app = await requireApp(ctx, p);
  let event;
  try {
    event = parseCloudEvent(raw);
  } catch (err) {
    throw badRequest((err as Error).message);
  }
  if (event.source !== appSource(app.client_id)) {
    ctx.log.warn('events.door.refused', { client: app.client_id, source: event.source, reason: 'source' });
    throw forbidden(`an event's source names its sender: this app sends as ${appSource(app.client_id)}, not ${event.source}`);
  }
  if (event.type === REPLY_EVENT || event.type === MAIL_EVENT) {
    if (!ctx.config.DISPATCH_CLIENT_ID || app.client_id !== ctx.config.DISPATCH_CLIENT_ID) throw forbidden(`only Dispatch hands the hub what a person sent back, and ${app.name} is not the client this hub knows it by (DISPATCH_CLIENT_ID)`);
    return takeAnswer(ctx, p, app.client_id, event);
  }
  if (event.type === WAITS_EVENT) {
    const waits = WaitsData.safeParse(event.data);
    if (!waits.success) throw badRequest(`a ${WAITS_EVENT} event's data is { people }, each an address: ${waits.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const people = await hearWaits(ctx, p.orgId, waits.data.people);
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, named: waits.data.people.length, people });
    return { event: 'heard', people };
  }
  if (event.type === RUNS_EVENT) {
    const ended = RunsData.safeParse(event.data);
    if (!ended.success) throw badRequest(`a ${RUNS_EVENT} event's data is { runs }, each a run's id: ${ended.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const runs = await hearRuns(ctx, p.orgId, ended.data.runs);
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, named: ended.data.runs.length, runs });
    return { event: 'heard', runs };
  }
  if (event.type === TRACKER_EVENT) {
    const changed = TrackerData.safeParse(event.data);
    if (!changed.success) throw badRequest(`a ${TRACKER_EVENT} event's data is { site, keys }: the tracker's address and the tickets that changed: ${changed.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const heard = await hearTickets(ctx, p.orgId, changed.data.site, changed.data.keys);
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, named: changed.data.keys.length, ...heard });
    return { event: 'heard', ...heard };
  }
  if (event.type === FORGE_EVENT) {
    const pushed = ForgeData.safeParse(event.data);
    if (!pushed.success) throw badRequest(`a ${FORGE_EVENT} event's data is { repository, branch }: the repository as host/owner/name, and the branch pushed to: ${pushed.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const heard = await hearPush(ctx, p.orgId, pushed.data.repository, pushed.data.branch);
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, repository: pushed.data.repository, ...heard });
    return { event: 'heard', ...heard };
  }
  if (event.type === THINGS_EVENT) {
    const changed = ThingsData.safeParse(event.data);
    if (!changed.success) throw badRequest(`a ${THINGS_EVENT} event's data is { things }: the address of each thing that changed, as its own system names it: ${changed.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const heard = await hearThings(ctx, p.orgId, changed.data.things, { by: app.name, event: event.id });
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, named: changed.data.things.length, ...heard });
    return { event: 'heard', ...heard };
  }
  if (event.type === ENTITIES_EVENT) {
    const changed = EntitiesData.safeParse(event.data);
    if (!changed.success) throw badRequest(`a ${ENTITIES_EVENT} event's data is { entities }: each thing the catalog keeps that changed, as kind/key: ${changed.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
    const heard = await hearThings(ctx, p.orgId, changed.data.entities.map(catalogThing), { by: app.name, event: event.id });
    ctx.log.info('events.door.heard', { client: app.client_id, event: event.id, type: event.type, named: changed.data.entities.length, ...heard });
    return { event: 'heard', ...heard };
  }
  if (event.type !== REQUEST_EVENT) throw badRequest(`the event door takes type ${REQUEST_EVENT}, ${WAITS_EVENT}, ${RUNS_EVENT}, ${TRACKER_EVENT}, ${FORGE_EVENT}, ${THINGS_EVENT}, ${ENTITIES_EVENT}, ${REPLY_EVENT}, or ${MAIL_EVENT}, not ${event.type}`);
  const data = RequestData.safeParse(event.data);
  if (!data.success) throw badRequest(`a ${REQUEST_EVENT} event's data is { title, body, scope, asker, for, by, kind, labels, files }: ${data.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
  const d = data.data;
  const kinds = [];
  const works = await appKindIds(ctx.db, app);
  const home = (await workspaceById(ctx.db, app.workspace_id))?.slug;
  const asked = d.kind ? await kindNamed(ctx.db, p.orgId, d.kind, home) : undefined;
  for (const id of asked ? [asked.id] : works) {
    const k = await kindById(ctx.db, id);
    if (k && isRequest(k.definition)) kinds.push(k);
  }
  if (d.kind && !(asked && works.includes(asked.id))) throw forbidden(`app ${app.name} works ${app.kinds.join(', ') || 'no kinds'}, not ${d.kind}`);
  if (kinds.length !== 1) throw badRequest(kinds.length ? `app ${app.name} works ${kinds.length} request kinds; name one with data.kind: ${kinds.map((k) => k.address).join(', ')}` : `app ${app.name} works no request kind${d.kind ? ` named ${d.kind}` : ''}; a request kind builds on the shipped request`);
  const scope = await checkScope(ctx.db, p.orgId, d.scope);
  const files = sentFiles(d.files ?? []);
  const words = sweptWords(d);
  const asker = await personVouched(ctx.db, p.orgId, d.asker);
  if (!asker || asker.disabled) throw new HttpError(422, `${d.asker} asks for nothing here: ${asker ? 'their account is disabled' : 'it is no address the hub reads'}`);
  const filing = `event:${event.source}:${event.id}`.slice(0, 200);
  const answer = await put(ctx, p, { kind: kinds[0]!.address, title: words.title, copied: true, ...(words.body !== undefined ? { body: words.body } : {}), ...(words.labels ? { labels: words.labels } : {}), scope, asker: asker.userId, ...(d.for !== undefined ? { for: d.for } : {}), ...(d.by === 'mail' ? { mailed: true } : {}) }, filing);
  // Each step after the filing is done once for an event, so one sent again finishes what the first did not.
  if (words.count || files.length) {
    const item = await maybe<{ item_id: string }>(ctx.db, 'select item_id from item_event_keys where org_id = $1 and key = $2', [p.orgId, filing]);
    const sent = `${event.source}\n${event.id}`;
    if (item && words.count) await noteOn(ctx, p, item.item_id, { type: 'masked', count: words.count, kinds: words.kinds }, `swept:${await sha256(sent)}`);
    if (item) await holdFiles(ctx, p.orgId, app.client_id, item.item_id, sent, files);
  }
  ctx.log.info('events.door.filed', { client: app.client_id, event: event.id, key: answer.key, status: answer.status, secrets: words.kinds, files: files.length });
  return { event: 'filed', answer: { ...answer, ...(words.kinds.length ? { secrets: words.kinds } : {}), ...(files.length ? { files: files.length } : {}) } };
}
