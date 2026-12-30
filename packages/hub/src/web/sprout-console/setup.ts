/** The steps that set Sprout up, and the need the Control room says of the ones left. */
import { can } from '../../roles.ts';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { orgCard, orgCardLines } from '../../cards/org.ts';
import { switches } from '../../live/switches.ts';
import { orgLimits } from '../../revise/limits.ts';
import { estateLayer } from '../../sprout/layers.ts';
import { chatsOn, type SproutConfig } from '../../sprout/settings.ts';
import { checksOf } from '../../sprout/watch/checks.ts';
import type { PaneNeed } from '../admin-pane/shape.ts';
import { sproutHref } from '../sprout-paths.ts';

/** The steps that set Sprout up, each with where it is done. */
async function steps(ctx: AppContext, orgId: string, s: SproutConfig): Promise<readonly { readonly done: boolean; readonly left: string; readonly href: string }[]> {
  const [layer, limits, checks, on] = await Promise.all([estateLayer(ctx.dbRead, orgId), orgLimits(ctx.dbRead, ctx.config, orgId), checksOf(ctx.dbRead, orgId), switches(ctx.dbRead, orgId)]);
  const card = (id: 'who' | 'rules' | 'cannot'): boolean => orgCardLines(orgCard(id), layer.cards[id]).length > 0;
  return [
    { done: s.waves.some((w) => w.pilot && w.who.length), left: 'name a pilot, who gets what is new first', href: sproutHref('people') },
    { done: card('who') || layer.text.trim().length > 0, left: 'write who you are', href: sproutHref('voice/card/who') },
    { done: card('rules'), left: 'turn on your house rules', href: sproutHref('voice/card/rules') },
    { done: card('cannot'), left: 'write what Sprout says when it cannot help', href: sproutHref('voice/card/cannot') },
    { done: on.some((x) => x.on), left: 'turn on an app', href: sproutHref('apps') },
    { done: limits.dailyUsd !== null || limits.monthlyUsd !== null, left: 'set what a person may spend', href: sproutHref('limits') },
    { done: checks.length > 0, left: 'add a question you know the answer to', href: sproutHref('answers') },
  ];
}

/** What is left of the setup, once Sprout is on, for whoever may finish it. */
export async function setupNeed(ctx: AppContext, p: Principal, s: SproutConfig): Promise<PaneNeed | undefined> {
  if (!chatsOn(s) || !can(p, 'sprout', 'act')) return undefined;
  const left = (await steps(ctx, p.orgId, s)).filter((x) => !x.done);
  if (!left.length) return undefined;
  const words = left.map((x) => x.left);
  return { id: 'sprout:setup', tone: 'warn', title: `Sprout's setup has ${left.length} ${left.length === 1 ? 'step' : 'steps'} left`, detail: `Next: ${words[0]}${left.length > 1 ? `, and ${left.length - 1} more` : ''}.`, act: { label: 'Finish it', href: left[0]!.href } };
}
