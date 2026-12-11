/**
 * The compliance reader's routes (VAN-5029 point 3): the page at
 * `/sprout/records`, a search, one kept conversation, and the log of looks.
 * Mounted before Sprout's own routes, so the page is never read as a
 * conversation's id. Each search and read needs a reason and is logged
 * before it answers.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { HubEnv } from '../web/env.ts';
import { HttpError } from '../http.ts';
import { sendPage } from '../web/app-page.ts';
import { isReader, looks, readRecord, searchRecords, WHY_MAX, type Look } from './record-reader.ts';
import { recordsSettings } from './records.ts';
import { SPROUT_PAGE } from './contract.ts';
import { overrides } from '../roles.ts';

export const RECORDS_PAGE = `${SPROUT_PAGE}/records`;
export const RECORDS_API = '/api/sprout/records';

/** The page's model: whether the caller reads records, and, for a reader or an admin, the latest looks. */
export interface SproutRecordsView {
  readonly mode: 'private' | 'records';
  readonly reader: boolean;
  readonly whyMax: number;
  readonly looks: readonly Look[];
}

function person(c: Context<HubEnv>): Principal {
  const p = c.get('principal');
  if (!p) throw new HttpError(401, 'sign in to read kept conversations');
  if (p.connector || p.module || p.mirror) throw new HttpError(403, 'a compliance reader is a person');
  return p;
}

export function recordRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get(RECORDS_PAGE, async (c) => {
    const p = person(c);
    const reader = await isReader(ctx.db, p);
    if (!reader && !overrides(p)) throw new HttpError(403, 'only a compliance reader the organization named at sprout, or an admin, opens this page');
    const view: SproutRecordsView = { mode: (await recordsSettings(ctx.db, p.orgId)).mode, reader, whyMax: WHY_MAX, looks: await looks(ctx.db, p, 50) };
    return sendPage(ctx, c, { title: 'Kept conversations', place: { kind: 'other' }, crumbs: [{ label: 'Sprout', href: SPROUT_PAGE }, { label: 'Kept conversations' }], view: { kind: 'sprout-records', ...view } });
  });

  app.get(RECORDS_API, async (c) => c.json({ matches: await searchRecords(ctx.db, person(c), { text: (c.req.query('q') ?? '').slice(0, 200), person: (c.req.query('person') ?? '').slice(0, 320), why: c.req.query('why') ?? '' }) }));
  app.get(`${RECORDS_API}/looks`, async (c) => c.json({ looks: await looks(ctx.db, person(c)) }));
  app.get(`${RECORDS_API}/:id`, async (c) => c.json(await readRecord(ctx.db, person(c), c.req.param('id'), c.req.query('why'))));
  return app;
}
