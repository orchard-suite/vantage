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
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { requireApp } from '../tracking/apps.ts';
import { kindByPrefix } from '../tracking/kinds.ts';
import { isRequest } from '../tracking/risk.ts';
import { checkScope } from '../tracking/owner.ts';
import { put, type WriteAnswer } from '../tracking/write.ts';
import { TITLE_MAX } from '../tracking/state.ts';
import { parseCloudEvent } from './envelope.ts';
import { personByAddress } from '../auth/people.ts';

/** The one type of event the door takes. */
export const REQUEST_EVENT = 'vantage.request.filed';

/** The source an app's events name: `app:<client id>`, the app whose token sends them. */
export const appSource = (clientId: string): string => `app:${clientId}`;

const RequestData = z
  .object({
    title: z.string().min(1).max(TITLE_MAX),
    body: z.string().max(20_000).optional(),
    scope: z.string().min(1).max(200),
    /** The person who asks, by their email in the hub. */
    asker: z.email(),
    /** The request kind to file into, by prefix; needed only when the app works more than one. */
    kind: z.string().min(1).max(12).optional(),
    /** Labels the request kind declares, checked as a put checks them. */
    labels: z.record(z.string().min(1).max(64), z.union([z.string().max(500), z.number()])).optional(),
  })
  .strict();

/** Files the request one event carries, after checking its sender. */
export async function fileRequestEvent(ctx: AppContext, p: Principal, raw: unknown): Promise<WriteAnswer> {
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
  if (event.type !== REQUEST_EVENT) throw badRequest(`the event door files requests; send type ${REQUEST_EVENT}, not ${event.type}`);
  const data = RequestData.safeParse(event.data);
  if (!data.success) throw badRequest(`a ${REQUEST_EVENT} event's data is { title, body, scope, asker, kind, labels }: ${data.error.issues.map((i) => `${i.path.join('.') || 'data'} ${i.message}`).join('; ')}`);
  const d = data.data;
  const kinds = [];
  for (const prefix of d.kind ? [d.kind.toUpperCase()] : app.kinds) {
    const k = await kindByPrefix(ctx.db, p.orgId, prefix);
    if (k && isRequest(k.definition)) kinds.push(k);
  }
  if (d.kind && !app.kinds.includes(d.kind.toUpperCase())) throw forbidden(`app ${app.name} works ${app.kinds.join(', ') || 'no kinds'}, not ${d.kind}`);
  if (kinds.length !== 1) throw badRequest(kinds.length ? `app ${app.name} works ${kinds.length} request kinds; name one with data.kind: ${kinds.map((k) => k.prefix).join(', ')}` : `app ${app.name} works no request kind${d.kind ? ` named ${d.kind}` : ''}; a request kind builds on the shipped request`);
  const asker = await personByAddress(ctx.db, p.orgId, d.asker);
  if (!asker) throw new HttpError(422, `no person ${d.asker} in this organization; the asker is a person of the hub`);
  const scope = await checkScope(ctx.db, p.orgId, d.scope);
  const answer = await put(ctx, p, { kind: kinds[0]!.prefix, title: d.title, copied: true, ...(d.body !== undefined ? { body: d.body } : {}), ...(d.labels !== undefined ? { labels: d.labels } : {}), scope, asker }, `event:${event.source}:${event.id}`.slice(0, 200));
  ctx.log.info('events.door.filed', { client: app.client_id, event: event.id, key: answer.key, status: answer.status });
  return answer;
}
