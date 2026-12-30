/**
 * Where Tender, the suite's device agent, tells how a person's computer is
 * doing (VANW-7614). Tender asks what the hub takes, then posts what
 * Vantage's own reader (reader/) read there. The device proves itself, never
 * a person's sign-in, and the hub takes a report only from a computer whose
 * person runs chats on one of theirs. Not found until the hub is
 * given the estate's device authority.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import type { AppContext } from '../context.ts';
import { ComputerReport, keepComputer, namedHosts } from '../sprout/room/computers.ts';
import type { HubEnv } from '../web/env.ts';
import { deviceDoor, MAX_BODY, type Device } from './device.ts';

const READER = 'vantage';
/** The version of the reader's report the hub reads. */
const VERSION = 1;
const PATH = `/tender/v1/readers/${READER}`;
/** How often a computer is asked to tell: a person looks at the page to see now. */
const EVERY = '1m';

const Envelope = z.object({ reader: z.literal(READER), version: z.number().int(), at: z.iso.datetime({ offset: true }), report: z.unknown() });

export function tenderRoutes(ctx: Pick<AppContext, 'config' | 'db' | 'log'>): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const { DEVICE_CA, DEVICE_ID_FROM, DEVICE_PERSON_FROM, PUBLIC_URL } = ctx.config;
  const door = DEVICE_CA ? deviceDoor({ audience: new URL(PUBLIC_URL).origin, roots: DEVICE_CA, deviceFrom: DEVICE_ID_FROM, personFrom: DEVICE_PERSON_FROM }) : undefined;

  /** The device, and who in the hub it belongs to; a refused one gets its answer here. */
  const admit = async (c: Context<HubEnv>, body: Buffer): Promise<{ readonly device: Device; readonly userId: string | undefined } | Response> => {
    if (!door) return c.notFound();
    const got = await door.check({ method: c.req.method, path: new URL(c.req.url).pathname, authorization: c.req.header('authorization'), body });
    if ('refused' in got) {
      ctx.log.info('device.refused', { ...got.refused });
      return c.text(got.refused.reason, 401, { 'www-authenticate': 'Device' });
    }
    const [user] = await ctx.db.query<{ id: string }>('select id from users where org_id = $1 and lower(email) = lower($2) and disabled_at is null', [DEFAULT_ORG, got.device.person]);
    return { device: got.device, userId: user?.id };
  };

  app.get(PATH, async (c) => {
    const who = await admit(c, Buffer.alloc(0));
    if (who instanceof Response) return who;
    const accept = who.userId !== undefined && (await namedHosts(ctx.db, DEFAULT_ORG, who.userId)).length > 0;
    return c.json({ accept, version: VERSION, every: EVERY });
  });

  app.post(PATH, bodyLimit({ maxSize: MAX_BODY, onError: (c) => c.text('the body is too large', 413) }), async (c) => {
    const body = Buffer.from(await c.req.arrayBuffer());
    const who = await admit(c, body);
    if (who instanceof Response) return who;
    const bad = (why: string): Response => {
      ctx.log.warn('device.report_unread', { device: who.device.id, why });
      return c.text(why, 400);
    };
    let said: unknown;
    try {
      said = JSON.parse(body.toString('utf8'));
    } catch {
      return bad('the body is not a report envelope');
    }
    const envelope = Envelope.safeParse(said);
    if (!envelope.success) return bad('the body is not a report envelope');
    if (envelope.data.version !== VERSION) return c.json({ version: VERSION }, 409);
    const report = ComputerReport.safeParse(envelope.data.report);
    if (!report.success) return bad(`the report is not version ${VERSION} of the ${READER} reader's`);
    const kept = who.userId !== undefined && (await keepComputer(ctx.db, { orgId: DEFAULT_ORG, userId: who.userId }, new Date(envelope.data.at), report.data));
    ctx.log.info('device.report', { device: who.device.id, kept });
    return c.body(null, 204);
  });
  return app;
}
