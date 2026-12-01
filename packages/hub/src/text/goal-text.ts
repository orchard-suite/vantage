/**
 * A goal's parts in the text space (VAN-3085): `#measure`, its values over
 * time, each with who set it and why; `#toward`, the items that work
 * toward it. Its children are its `#parts`, like any parent's.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Found } from '../tracking/access.ts';
import { isGoal, readingsOf, towardItems, valueText } from '../tracking/goal.ts';
import { actingText, people } from '../tracking/read.ts';

function goalOnly(f: Found, part: string): void {
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; only a goal has #${part}`);
}

/** A goal's measures, newest first, a page at a time. */
export async function measurePart(ctx: AppContext, f: Found, before: number | undefined): Promise<string> {
  goalOnly(f, 'measure');
  const r = await readingsOf(ctx.dbRead, f.item.id, before ? { before } : {});
  const who = await people(ctx, r.rows.map((x) => x.actor));
  const agents = await agentLabels(ctx.dbRead, r.rows.map((x) => x.agent));
  const unit = typeof f.item.labels['unit'] === 'string' ? f.item.labels['unit'] : undefined;
  const lines = r.rows.map((x) => `${x.at.slice(0, 16).replace('T', ' ')}  ${valueText(x.value, unit)}  ${x.from ? `read from ${x.from}` : x.actor ? actingText(who.get(x.actor) ?? 'a person', x.agent ? (agents.get(x.agent) ?? 'an agent') : undefined) : 'the hub'}${x.note ? `: ${x.note.split('\n')[0]}` : ''}`);
  const target = typeof f.item.labels['target'] === 'number' ? `, target ${valueText(f.item.labels['target'], unit)}` : '';
  return [`${f.item.key} measures, newest first${target}${r.rows.length ? '' : ': none yet; measure it with vantage_item {"actions":[{"item":"' + f.item.key + '","measure":42,"note":"why"}]}'}`, ...lines, ...(r.next ? [`more: vantage_read ${f.item.key}#measure<${r.next}`] : [])].join('\n');
}

/** The items that work toward a goal. */
export async function towardPart(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  goalOnly(f, 'toward');
  const r = await towardItems(ctx, p, f.item.id);
  const done = r.rows.filter((x) => x.class === 'done').length;
  return [
    `${f.item.key} toward it: ${r.rows.length + r.hidden} item${r.rows.length + r.hidden === 1 ? '' : 's'}, ${done} done${r.hidden ? `, ${r.hidden} you may not see` : ''}`,
    ...r.rows.map((x) => `  ${x.key}  ${x.state}  ${x.title}${x.workspace !== '' ? `  (${x.workspace})` : ''}`),
    ...(r.rows.length ? [] : [`link one: vantage_item {"actions":[{"item":"VAN-12","link":{"rel":"toward","target":"${f.item.key}"}}]}`]),
  ].join('\n');
}
