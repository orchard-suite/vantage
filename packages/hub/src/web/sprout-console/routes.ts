/**
 * The Sprout section of Admin at /admin/sprout (VAN-5021 point 19): its
 * first page, a page for each thing in its nav, one problem, one card, and
 * one person under them, and the pages where a part is changed whole. Every
 * system role reads all of it, and the roles table says who acts (VAN-2034).
 */
import { Hono, type Context } from 'hono';
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { sproutForm } from '../../cards/form.ts';
import { maybe } from '../../db/db.ts';
import { requireRoom } from '../../roles.ts';
import { ESTATE, layerVersions } from '../../sprout/layers.ts';
import { personStack } from '../../sprout/stack.ts';
import { sproutThing } from '../../sprout/text.ts';
import { agentsData, agentsPage } from '../admin-agents.ts';
import { sproutAdminData } from '../admin-sprout-data.ts';
import { adminSproutModel, type AdminSproutModel } from '../admin-sprout.ts';
import type { HubEnv } from '../env.ts';
import { sendAdmin } from '../settings-send.ts';
import { OLD_TABS, sproutHref, SPROUT_PAGE_NAME, SPROUT_ROOM, SPROUT_UNDER, type SproutPage, type SproutUnder } from '../sprout-paths.ts';
import { toolsData, toolsPage } from '../tools.ts';
import { readsMeter, sproutReadsModel } from '../your-sprout.ts';
import { at } from './page-kit.ts';
import { consolePage } from './pages.ts';

const isUnder = (path: string): path is SproutUnder => Object.hasOwn(SPROUT_UNDER, path);

/** What one page reads beside the settings and the layers. */
async function extra(ctx: AppContext, p: Principal, under: SproutUnder): Promise<Pick<AdminSproutModel, 'toolsPage' | 'agentsPage' | 'cards' | 'reads'>> {
  switch (under) {
    case 'apps/all': return { toolsPage: toolsPage(await toolsData(ctx, p)) };
    case 'agents/all': return { agentsPage: agentsPage(await agentsData(ctx, p)) };
    case 'voice/form': {
      const [form, org] = await Promise.all([sproutForm(ctx.dbRead, p.orgId), maybe<{ name: string }>(ctx.dbRead, 'select name from orgs where id = $1', [p.orgId])]);
      return { cards: { form, org: org?.name ?? 'your organization' } };
    }
    case 'voice/reads': {
      const stack = await personStack(ctx, p);
      return { reads: sproutReadsModel(stack, readsMeter(stack, BUDGET.standing.stack)) };
    }
    default: return {};
  }
}

export function sproutConsoleRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const reads = (c: Context<HubEnv>): Principal => requireRoom(c.get('principal'), 'sprout', 'read');

  const under = async (c: Context<HubEnv>, p: Principal, path: SproutUnder): Promise<Response> => {
    const [data, settings, versions, more] = await Promise.all([sproutAdminData(ctx, p), sproutThing(ctx, p, 'sprout'), layerVersions(ctx.dbRead, p.orgId, ESTATE, 20), extra(ctx, p, path)]);
    // The organization's words are edited as their live text alone; their history and going back are the page's own controls.
    const layer = { address: 'instructions', version: String(versions[0]?.version ?? 0), text: versions.find((l) => l.state === 'live')?.text ?? '' };
    const on = path.split('/')[0] as SproutPage;
    return sendAdmin(ctx, c, p, 'sprout', SPROUT_UNDER[path], { kind: 'admin-sprout', ...adminSproutModel(data, settings, layer, path, more) }, [{ label: SPROUT_PAGE_NAME[on], href: sproutHref(on) }, { label: SPROUT_UNDER[path] }], on);
  };

  const page = async (c: Context<HubEnv>): Promise<Response> => {
    const p = reads(c);
    const path = c.req.path.slice(SPROUT_ROOM.length).replace(/^\/|\/$/g, '');
    const tab = c.req.query('tab');
    if (!path && tab) return c.redirect(OLD_TABS[tab] ?? SPROUT_ROOM, 301);
    if (isUnder(path)) return under(c, p, path);
    const found = await consolePage(await at(ctx, p, { period: c.req.query('period'), pick: c.req.query('app') }), decodeURIComponent(path));
    const past = !found.on ? [] : found.under ? [{ label: SPROUT_PAGE_NAME[found.on], href: sproutHref(found.on) }, { label: found.page.title }] : [{ label: SPROUT_PAGE_NAME[found.on] }];
    return sendAdmin(ctx, c, p, 'sprout', found.page.title, { kind: 'sprout-console', ...found.page }, past, found.on ?? 'home');
  };
  app.get('/', page);
  app.get('/*', page);
  return app;
}
