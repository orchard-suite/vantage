/**
 * The front door's page (VAN-5076): `/go/<act>` reads the act and its
 * inputs, and answers what the app fills in for the person to send. A
 * browser that is not signed in goes through the hub's sign-in and comes
 * back to the same address, so a door outside never holds a credential.
 * The page writes nothing: the person's yes on the card it opens does.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { unauthorized } from '../http.ts';
import type { HubEnv } from '../web/env.ts';
import { sendPage, type PageModel } from '../web/app-page.ts';
import { GO_PATH, goActLines, isGoAct, pointerLines, pointsOf, readGo, type GoInputs, type GoPoints } from './acts.ts';

/** What the app does with an act: asks in a conversation whether to send what the link points at, or opens the create form filled in. */
export type GoPlan =
  | { readonly to: 'chat'; readonly chat: 'today' | 'new'; readonly say?: string; readonly points?: GoPoints }
  | { readonly to: 'create'; readonly kind?: string; readonly space?: string; readonly title: string; readonly desc: string };

/** The page: the plan the app carries out at once, or why the address is no act, with every act it could be. */
export interface GoView {
  readonly plan?: GoPlan;
  readonly refused?: string;
  readonly acts: ReturnType<typeof goActLines>;
}

/** A new item's description: the person's own words first, then a line for each thing the inputs point at. */
const draftOf = (inputs: GoInputs): string => [inputs.say?.trim(), ...pointerLines(inputs)].filter(Boolean).join('\n\n');

export function planOf(act: 'tell' | 'ask' | 'file', inputs: GoInputs): GoPlan {
  if (act === 'file') {
    const kind = inputs.kind;
    return { to: 'create', ...(kind ? { kind, space: kind.split('/')[0]! } : {}), title: inputs.title ?? inputs.subject ?? '', desc: draftOf(inputs) };
  }
  const say = inputs.say?.trim();
  const points = pointsOf(inputs);
  return { to: 'chat', chat: act === 'tell' ? 'today' : 'new', ...(say ? { say } : {}), ...(points ? { points } : {}) };
}

export function goRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const page = (view: GoView): PageModel => ({ title: view.refused ? 'No such act' : 'Opening Vantage', place: { kind: 'other' }, view: { kind: 'go', ...view } });
  const answer = (act: string, query: URLSearchParams): GoView => {
    const read = readGo(act, query);
    return read.ok ? { plan: planOf(read.act, read.inputs), acts: goActLines() } : { refused: read.why, acts: goActLines() };
  };
  app.get(GO_PATH, async (c) => {
    if (!c.get('principal')) throw unauthorized();
    return sendPage(ctx, c, page({ refused: 'name an act after /go/', acts: goActLines() }));
  });
  app.get(`${GO_PATH}/:act`, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const view = answer(c.req.param('act'), new URL(c.req.url).searchParams);
    ctx.log.info('go.opened', { act: isGoAct(c.req.param('act')) ? c.req.param('act') : 'unknown', ok: !view.refused, userId: p.userId });
    return sendPage(ctx, c, page(view));
  });
  return app;
}
