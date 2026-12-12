/**
 * A goal's parts in the text space (VAN-3085, VAN-3105): `#measure`, its
 * two parts now and over time, then each measure and attestation with who
 * made it and why; `#toward`, the items that work
 * toward it. Its children are its `#parts`, like any parent's. A
 * workspace's `#goals` is its goals for a year; a personal workspace's is
 * its owner's goals in every workspace (VAN-3108).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Found } from '../tracking/access.ts';
import { dayOf } from '../day.ts';
import { goalOf, goalText, historyOf, isGoal, partsText, readingsOf, towardItems, valueText, type GoalReading } from '../tracking/goal.ts';
import { sightOf, type SightGoal, type SightStep } from '../tracking/goal-sight.ts';
import { paceText } from '../tracking/goal-pace.ts';
import { partsWords, pct } from '../tracking/goal-parts.ts';
import { goalsView, type GoalRow } from '../tracking/goals-view.ts';
import type { PersonGoalRow, PersonGoals } from '../tracking/my-goals.ts';
import { dueOf, openDay } from '../tracking/goal-checkpoint.ts';
import { checkpointsText } from '../tracking/goal-settings.ts';
import { actingText, people } from '../tracking/read.ts';
import { GOALS_PART, PACK_PART, listAddress } from './address.ts';
import { packOf } from '../tracking/goal-pack.ts';
import { packText } from './pack-text.ts';
import { PERSONAL, personalWorkspace } from './workspace-at.ts';

function goalOnly(f: Found, part: string): void {
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; only a goal has #${part}`);
}

/** How many points of a goal's history `#measure` names in its head. */
const HISTORY_SHOWN = 12;


/** A goal's measures and its owner's attestations, newest first, a page at a time, under both parts and their history (VAN-3105). */
export async function measurePart(ctx: AppContext, p: Principal, f: Found, before: number | undefined): Promise<string> {
  goalOnly(f, 'measure');
  const r = await readingsOf(ctx.dbRead, f.item.id, before ? { before } : {});
  const who = await people(ctx, r.rows.map((x) => x.actor));
  const agents = await agentLabels(ctx.dbRead, r.rows.map((x) => x.agent));
  const unit = typeof f.item.labels['unit'] === 'string' ? f.item.labels['unit'] : undefined;
  const by = (x: GoalReading): string => (x.from ? `read from ${x.from}` : x.actor ? actingText(who.get(x.actor) ?? 'a person', x.agent ? (agents.get(x.agent) ?? 'an agent') : undefined) : 'the hub');
  const lines = r.rows.map((x) => `${x.at.slice(0, 16).replace('T', ' ')}  ${x.part === 'attested' ? `attested ${x.value > 0 ? '+' : ''}${x.value} points` : `measured ${valueText(x.value, unit)}`}  ${by(x)}${x.note ? `: ${x.note.split('\n')[0]}` : ''}`);
  const target = typeof f.item.labels['target'] === 'number' ? `, target ${valueText(f.item.labels['target'], unit)}` : '';
  const head = `${f.item.key} measures and attestations, newest first${target}${r.rows.length ? '' : ': none yet; measure it with vantage_item {"actions":[{"item":"' + f.item.key + '","measure":42,"note":"why"}]}'}`;
  const first = before
    ? []
    : await (async () => {
        const g = await goalOf(ctx, p, f.item);
        const history = (await historyOf(ctx.dbRead, f.item)).slice(-HISTORY_SHOWN);
        return [
          `now: ${partsText(g)}${g.own ? `; its owner's own work ${g.own.progress !== undefined ? pct(g.own.progress) : 'not measured yet'}, beside ${g.children.total} child goal${g.children.total === 1 ? '' : 's'} (each child's measures are on its own #measure)` : ''}`,
          ...(history.length ? [`history, attributed + attested, on today's tree: ${history.map((h) => `${h.at.slice(0, 10)} ${h.attributed !== undefined ? pct(h.attributed) : 'none'} + ${pct(h.attested)}`).join(', ')}`] : []),
        ];
      })();
  return [head, ...first, ...lines, ...(r.next ? [`more: vantage_read ${f.item.key}#measure<${r.next}`] : [])].join('\n');
}

/**
 * A workspace's goals for a year, `<workspace>#goals:2027`: the view people
 * read at /w/<workspace>/goals, nested under their parents, each with its
 * progress. `#goals` alone is this year.
 */
export async function workspaceGoalsText(ctx: AppContext, p: Principal, slug: string, part: string): Promise<string> {
  const pack = PACK_PART.exec(part);
  // `~` is the caller's own space; any other slug is a personal space the pack itself checks, since a manager is no member of it.
  if (pack) return packText(await packOf(ctx, p, slug === PERSONAL ? (await personalWorkspace(ctx, p, 'viewer')).slug : slug, pack[1]!, pack[2]));
  const asked = GOALS_PART.exec(part)?.[1];
  const v = await goalsView(ctx, p, slug, asked ? Number(asked) : Number(dayOf().slice(0, 4)));
  if (v.person) return personText(v.person, v.workspace, v.years);
  if (!v.kinds.length) return `${v.workspace} keeps no kind built on base: goal, so it has no goals; a kind block with base: goal makes one (guide#goals)`;
  const line = (g: GoalRow, depth: number): string[] => [
    `${'  '.repeat(depth + 1)}${g.key}  ${g.state}  ${g.title}${g.weight !== undefined ? `  weight ${g.weight}` : ''}${g.owner ? `  owner ${g.owner}` : ''}  ${goalText(g.goal, true)}`,
    ...g.children.flatMap((c) => line(c, depth + 1)),
  ];
  const kinds = v.kinds.map((k) => `${k.name} (${listAddress(k.address)})`).join(', ');
  const lines = v.goals.flatMap((g) => line(g, 0));
  return [
    `${v.workspace} goals for ${v.year}: ${v.total} in ${kinds}`,
    ...lines,
    ...(v.total > lines.length ? [`${v.total - lines.length} more not shown; page through them with vantage_outline "?workspace: ${v.workspace} base: goal label: year=${v.year}"`] : []),
    `read one: vantage_read <key>; its measures <key>#measure, its notes <key>#notes, what works toward it <key>#toward. ${v.years.length ? `Another year: ${v.years.map((y) => `${v.workspace}#goals:${y}`).join(', ')}` : ''}`,
  ].join('\n');
}

/** A person's goals for a year in text (VAN-3108): Department, Personal, then the dropped, with their review weights summed. */
function personText(v: PersonGoals, workspace: string, years: readonly number[]): string {
  const line = (g: PersonGoalRow): string => `  ${g.key}  ${g.state}  ${g.title}  in ${g.workspace}${g.weight !== undefined ? `  weight ${g.weight}` : '  no weight'}  ${goalText(g.goal, true)}`;
  const drafts = v.readOnly ? [] : v.checkpoints.filter((c) => [...c.goal, ...c.person].some((f) => f.drafted));
  const group = (label: string, rows: readonly PersonGoalRow[]): string[] => [`${label} (${rows.length})${rows.length ? ':' : ': none'}`, ...rows.map(line)];
  return [
    `${v.readOnly ? `${v.person.name}'s goals` : 'my goals'} for ${v.year}, in every workspace: review weights ${v.weight} of 100${v.weights ? ` (${v.weights})` : ''}; ${checkpointsText(v.checkpoints)}${v.readOnly ? '; you read them as their manager and change nothing' : ''}`,
    ...group('Department', v.department),
    ...group('Personal', v.personal),
    ...(v.dropped.length ? group('Dropped', v.dropped) : []),
    ...(v.closed ? [`${v.closed} more you may not open`] : []),
    ...(v.reports.length ? [`your reports: ${v.reports.map((r) => `${r.name} at ${r.workspace}#goals:${v.year}`).join(', ')}`] : []),
    `each checkpoint's pack, every field ready to copy: ${v.checkpoints.map((c) => `${workspace}#goals.${c.id}`).join(', ')}`,
    ...(drafts.length ? [`rounds with a field to draft, each from the day it opens through the day it is due: ${drafts.map((c) => (c.every ? `${c.id} every week, Monday to Friday, at ${workspace}#goals.${c.id}:<its Monday>` : `${c.id} ${openDay(c, String(v.year))} to ${dueOf(c, String(v.year))} at ${workspace}#goals.${c.id}:${v.year}`)).join('; ')}`] : []),
    `read one: vantage_read <key>. ${years.length ? `Another year: ${years.map((y) => `${workspace}#goals:${y}`).join(', ')}` : ''}`,
  ].join('\n');
}

/** A goal on a line: its total and the two parts of it, in words. */
export const sightParts = (g: SightGoal): string => (g.progress === undefined ? 'not measured yet' : `${pct(g.progress)} (${partsWords(g)})`);

/** A goal on a line, in one line: the little a reader of another goal sees of it (VAN-2035). */
const sightLine = (g: SightGoal): string =>
  `${g.key}  ${g.state}  ${g.title}${g.owner ? `  owner ${g.owner}` : '  no owner'}${g.period ? `  ${g.period.start} to ${g.period.end}` : ''}  ${sightParts(g)}${g.pace !== undefined ? `, ${paceText(g.pace, g.behind === true)}` : ''}${g.closed ? '  (you may not open it)' : ''}`;

const HIDDEN = 'a goal in a protected area, counted and not named';
const shareText = (share: number | undefined): string => (share !== undefined ? `share ${share}` : 'no share');
const carriesText = (x: number): string => `${Math.round(x * 1000) / 10}%`;

/**
 * A goal's line of sight, `GOAL-3#line` (VAN-2035): every goal above it,
 * through every parent, to the top, and the goals beside it under each
 * parent, with what it carries of each goal at the top.
 */
export async function linePart(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  goalOnly(f, 'line');
  const s = await sightOf(ctx, p, f.item);
  const key = f.item.key;
  if (!s.above.length) return `${key} is part of no goal, so it is the top of its own line; put it under one with vantage_item {"actions":[{"item":"${key}","link":{"rel":"part-of","target":"<goal>","share":25}}]}`;
  const step = (below: string, x: SightStep, depth: number): string[] => {
    const pad = '  '.repeat(depth);
    const name = x.goal?.key ?? 'that goal';
    return [
      `${pad}${x.goal ? sightLine(x.goal) : HIDDEN}; ${below} is ${shareText(x.share)} of it, ${carriesText(x.carries)} of it by the rollup`,
      ...(x.beside.length ? [`${pad}  beside ${below} under ${name}: ${x.beside.length + x.more}`, ...x.beside.map((b) => `${pad}    ${b.goal ? sightLine(b.goal) : HIDDEN}; ${shareText(b.share)}`), ...(x.more ? [`${pad}    ${x.more} more not listed`] : [])] : [`${pad}  nothing beside ${below} under ${name}`]),
      ...(x.above.length ? [`${pad}  above ${name}:`, ...x.above.flatMap((a) => step(name, a, depth + 2))] : []),
    ];
  };
  return [
    `${key} line of sight: it carries ${s.tops.map((t) => `${carriesText(t.carries)} of ${t.goal ? `${t.goal.key} (${t.goal.title})` : HIDDEN}`).join(', ')}`,
    `above ${key}:`,
    ...s.above.flatMap((x) => step(key, x, 1)),
    'each goal here shows its key, state, title, owner, period, and progress, and nothing else of it; read one you may open with vantage_read <key>',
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
