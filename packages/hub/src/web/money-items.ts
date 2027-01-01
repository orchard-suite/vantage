/**
 * What builders' work cost, one row for each item (VAN-5106): how long they
 * worked on it in the month, how many of its stretches were long, how often
 * one started again by itself, and what it spent. A person at the item sees
 * how the work went and never this. An item in a restricted area is counted
 * with the others there, never named (VAN-2039).
 */
import { spanText, stretchMinutes } from '@vantage/layout/folded-lane';
import type { AppContext } from '../context.ts';
import { addMonths } from '../day.ts';
import { spaces } from '../shared/facts.ts';
import { stretchesIn } from '../sprout/stretches.ts';
import { itemLink } from '../text/links.ts';
import type { TurnCaps } from '../hub-settings.ts';

export interface MoneyItemRow {
  readonly id: string;
  readonly title: string;
  /** Its key and its page; none for what is counted together. */
  readonly key?: string;
  readonly href?: string;
  readonly worked: string;
  readonly long: number;
  readonly restarts: number;
  /** In dollars, or `no price` where its runs named none, as on a plan paid by the month. */
  readonly spent: string;
}

export interface MoneyItems {
  readonly rows: readonly MoneyItemRow[];
  /** How much one stretch may take, in dollars: an answer, and the most one that is still getting somewhere gets; and a builder. */
  readonly caps: { readonly answer: string; readonly builder: string };
}

const AREA = 'Work in restricted areas';
const plain = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export async function moneyItems(ctx: AppContext, orgId: string, month: Date, caps: TurnCaps, now = Date.now()): Promise<MoneyItems> {
  const until = addMonths(month, 1);
  const [work, spent, places] = await Promise.all([
    stretchesIn(ctx, orgId, month, until, now),
    ctx.dbRead.query<{ item: string; usd: number }>(
      `select c.item_id as item, sum(t.cost_usd)::float8 as usd from sprout_turn_rows t join sprout_conversations c on c.id = t.conversation_id
        where t.org_id = $1 and t.created_at >= $2 and t.created_at < $3 and c.works = 'start' and c.item_id is not null group by 1`,
      [orgId, month, until],
    ),
    spaces(ctx.dbRead, orgId),
  ]);
  const cost = new Map(spent.map((x) => [x.item, x.usd]));
  const ids = [...new Set([...work.keys(), ...cost.keys()])];
  const named = new Map((await ctx.dbRead.query<{ id: string; key: string; title: string; workspace_id: string }>('select id, key, title, workspace_id from items where id = any($1::text[])', [ids])).map((r) => [r.id, r]));
  const sums = new Map<string, { title: string; key?: string; href?: string; worked: number; long: number; restarts: number; usd: number }>();
  for (const id of ids) {
    const item = named.get(id);
    const place = item && places.byId.get(item.workspace_id);
    const hidden = !item || !place || place.kind === 'area';
    const at = hidden ? AREA : id;
    const row = sums.get(at) ?? { title: hidden ? AREA : item.title, ...(hidden ? {} : { key: item.key, href: itemLink(ctx, place.slug, item.key) }), worked: 0, long: 0, restarts: 0, usd: 0 };
    for (const s of work.get(id) ?? []) {
      row.worked += stretchMinutes(s, now);
      row.long += s.long ? 1 : 0;
      row.restarts += s.restarts ?? 0;
    }
    row.usd += cost.get(id) ?? 0;
    sums.set(at, row);
  }
  // Work that has only just begun has nothing to say yet.
  const rows = [...sums].filter(([, r]) => r.worked >= 1 || r.usd > 0).sort(([, a], [, b]) => b.usd - a.usd || b.worked - a.worked).map(([id, r]): MoneyItemRow => ({ id, title: r.title, ...(r.key ? { key: r.key } : {}), ...(r.href ? { href: r.href } : {}), worked: spanText(r.worked), long: r.long, restarts: r.restarts, spent: r.usd > 0 ? `$${r.usd.toFixed(2)}` : 'no price' }));
  return { rows, caps: { answer: `${plain(caps.turn_usd)}${caps.big_job_usd > caps.turn_usd ? `, up to ${plain(caps.big_job_usd)}` : ''}`, builder: plain(caps.builder_usd) } };
}
