/**
 * A goal's parts in the text space (VAN-3085): `#measure`, its values over
 * time, each with who set it and why; `#toward`, the items that work
 * toward it. Its children are its `#parts`, like any parent's. A
 * workspace's `#goals` is its goals for a year.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Found } from '../tracking/access.ts';
import { dayOf } from '../day.ts';
import { goalText, isGoal, readingsOf, towardItems, valueText } from '../tracking/goal.ts';
import { goalsView, type GoalRow } from '../tracking/goals-view.ts';
import { actingText, people } from '../tracking/read.ts';
import { GOALS_PART } from './address.ts';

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

/**
 * A workspace's goals for a year, `<workspace>#goals:2027`: the view people
 * read at /w/<workspace>/goals, nested under their parents, each with its
 * progress. `#goals` alone is this year.
 */
export async function workspaceGoalsText(ctx: AppContext, p: Principal, slug: string, part: string): Promise<string> {
  const asked = GOALS_PART.exec(part)?.[1];
  const v = await goalsView(ctx, p, slug, asked ? Number(asked) : Number(dayOf().slice(0, 4)));
  if (!v.kinds.length) return `${v.workspace} keeps no kind built on base: goal, so it has no goals; a kind block with base: goal makes one (guide#goals)`;
  const line = (g: GoalRow, depth: number): string[] => [
    `${'  '.repeat(depth + 1)}${g.key}  ${g.state}  ${g.title}${g.weight !== undefined ? `  weight ${g.weight}` : ''}${g.owner ? `  owner ${g.owner}` : ''}  ${goalText(g.goal)}`,
    ...g.children.flatMap((c) => line(c, depth + 1)),
  ];
  const kinds = v.kinds.map((k) => `${k.prefix} (${k.name})`).join(', ');
  const lines = v.goals.flatMap((g) => line(g, 0));
  return [
    `${v.workspace} goals for ${v.year}: ${v.total} in ${kinds}${v.weights ? `; ${v.weights}` : ''}`,
    ...lines,
    ...(v.total > lines.length ? [`${v.total - lines.length} more not shown; page through them with vantage_outline "?workspace: ${v.workspace} base: goal label: year=${v.year}"`] : []),
    `read one: vantage_read <key>; its measures <key>#measure, its notes <key>#notes, what works toward it <key>#toward. ${v.years.length ? `Another year: ${v.years.map((y) => `${v.workspace}#goals:${y}`).join(', ')}` : ''}`,
  ].join('\n');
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
