/**
 * Work in a plan nobody has started, as its page says it (VAN-3211). A plan
 * that starts by itself says the day, and the reader who picked it may start
 * the work now or pick another. Any other plan waits for its person, so the
 * plan leads.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { weekDay } from '../day.ts';
import { maybe } from '../db/db.ts';
import { reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import type { SelfStart } from '../tracking/plan-auto.ts';
import { ASIDE } from '../tracking/zoom-read.ts';
import type { CardBtn, Draft } from './item-acts.ts';
import { escapeHtml } from './html.ts';
import { WORDS } from './item-card-words.ts';
import type { Named } from './item-go.ts';
import { itemUrl } from './work-page.ts';

/** The plan an item is in that nobody has run. */
export interface DraftPlan extends Named {
  /** The day it starts by itself, and whether the reader may move this work to another. */
  readonly day?: { readonly on: string; readonly says: string; readonly moves: boolean };
  /** What the Start card the work came from said stays broken until it starts. */
  readonly stuck?: string;
}

/** The plan an item is in that nobody has run, when the reader may see it: starting that plan is what puts the item in line. */
export async function draftPlanOf(ctx: AppContext, p: Principal, f: Found): Promise<DraftPlan | undefined> {
  if (!f.item.plan) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const row = await maybe<{ key: string; title: string; slug: string; day: string | null; auto: SelfStart | null }>(
    ctx.dbRead,
    `select i.key, i.title, w.slug, i.labels ->> 'start' as day, i.auto from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.id = $1 and i.class = 'not-started' and not ${ASIDE} and ${vis.sql}`,
    [f.item.plan.id, ...vis.params],
  );
  if (!row) return undefined;
  const stuck = f.item.auto?.from?.stuck;
  return {
    key: row.key,
    title: row.title,
    url: itemUrl(row.slug, row.key),
    ...(row.auto && row.day ? { day: { on: row.day, says: weekDay(row.day), moves: !!row.auto.day && row.auto.by === p.userId } } : {}),
    ...(stuck ? { stuck } : {}),
  };
}

interface Acts {
  /** Starts this work alone, now. */
  readonly start: (words: string, quiet: boolean) => CardBtn | undefined;
  readonly elsewhere: CardBtn | undefined;
  readonly sprout: CardBtn | undefined;
  /** What it was held up by, in a sentence each. */
  readonly behind: readonly string[];
  readonly ends: Draft['ends'];
}

/** The card of work in a plan nobody has started. */
export function putOffCard(d: DraftPlan, a: Acts): Draft {
  const plan: CardBtn = { kind: 'link', href: d.url, label: 'Open the plan', tone: d.day ? 'plain' : 'primary' };
  if (!d.day) return { at: 'in-plan', pill: ['In a plan', 'plain'], line: { dot: 'plain', html: 'Its plan has not started', under: a.behind }, say: 'Its plan has not started.', bar: [plan, a.start(WORDS.alone, true), a.elsewhere], more: [a.sprout], ends: a.ends };
  const html = `Starts by itself on ${escapeHtml(d.day.says)}`;
  return {
    at: 'put-off',
    pill: ['Scheduled', 'plain'],
    line: { dot: 'plain', html: `<b>${html}</b>`, under: a.behind },
    say: `It starts by itself on ${d.day.says}.`,
    bar: [a.start('Start now', false), d.day.moves ? { kind: 'day', on: d.day.on, label: 'Change day' } : plan],
    more: [d.day.moves ? plan : undefined, a.sprout],
    ends: a.ends,
  };
}
