/**
 * Forecasts in words, for a card, a part, an outline, and a page
 * (VAN-3030). A line says the range and where it comes from; a part says
 * what the item waits on, its lane, and, for a milestone, the critical
 * path with each item's slack.
 */
import type { Db } from '../db/db.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { agentLabels } from '../auth/agents.ts';
import type { Owner } from '../tracking/state.ts';
import { scopeRows } from '../scopes/repo.ts';
import { groupText, type Flow, type Group } from './flow.ts';
import { holdShort, holdText, type Hold } from './holds.ts';
import { MIN_SAMPLES, type Basis } from './basis.ts';
import type { ItemForecast, MilestoneForecast, PathStep, TeamPart } from './simulate.ts';

/** Owners by their `user:<id>` or `team:<id>`, in the words people use. */
export async function ownerNames(db: Db, keys: readonly (string | null)[]): Promise<Map<string, string>> {
  const owners = keys.flatMap((k): Owner[] => {
    const m = k ? /^(user|team):(.+)$/.exec(k) : null;
    return m ? [{ kind: m[1] as Owner['kind'], id: m[2]! }] : [];
  });
  return ownerLabels(db, owners);
}

const scopeKey = (id: string): string => `scope:${id}`;

/** Every name an item's forecast says: its owner's, by `user:<id>` or `team:<id>`, and its teams', by `scope:<id>`. */
export async function basisNames(db: Db, orgId: string, f: Pick<ItemForecast, 'basis' | 'teams' | 'scope'> | undefined): Promise<Map<string, string>> {
  if (!f) return new Map();
  const names = f.basis.group === 'owner' ? await ownerNames(db, [f.basis.name]) : new Map<string, string>();
  if (f.scope || f.teams) for (const s of await scopeRows(db, orgId)) names.set(scopeKey(s.id), s.name);
  return names;
}

const teamName = (scope: string, names: ReadonlyMap<string, string>): string => names.get(scopeKey(scope)) ?? 'its team';
const times = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Why a team's own history is not used yet: how many finished items it has, of those a forecast needs. */
const freshText = (n: number): string => (n ? `only ${n} of the ${MIN_SAMPLES} finished items a forecast needs` : 'no finished items');

/** How many parts an epic still gains, in words: about so many when most of its trials gained some, else up to so many. */
const moreText = (m: NonNullable<Basis['more']>): string => (m.p50 ? `about ${m.p50} more likely` : `maybe up to ${m.p85} more`);

export function basisText(b: Basis, names: ReadonlyMap<string, string>): string {
  const more = b.more ? `, and ${moreText(b.more)}` : '';
  return `${basisSource(b, names)}${more}${b.fresh ? `, since ${teamName(b.fresh.scope, names)} has no history yet (${freshText(b.fresh.n)})` : ''}`;
}

function basisSource(b: Basis, names: ReadonlyMap<string, string>): string {
  const size = b.size ? ` of size ${b.size}` : b.scaled ? `, scaled to size ${b.scaled}` : '';
  switch (b.group) {
    case 'parts':
      return `the last of ${b.name}`;
    case 'step':
      return `${b.n} earlier runs of this step, from ${b.name}`;
    case 'scope':
      return `${b.n} cycle times of ${teamName(b.name, names)}${size}`;
    case 'stated':
      return `the ${b.hours} hours a week ${teamName(b.name, names)} states`;
    case 'owner':
      return `${b.n} cycle times of ${names.get(b.name) ?? 'its owner'}${size}`;
    case 'kind':
      return `${b.n} cycle times of ${b.name} items${size}`;
    case 'all':
      return `${b.n} cycle times of all work${size}`;
  }
}

/** Where an item's forecast comes from, as one sentence a person reads on its page. */
export function basisSentence(b: Basis, names: ReadonlyMap<string, string>): string {
  if (b.group === 'stated') return `${teamName(b.name, names)} has no history yet (${freshText(b.n)}), so this counts on the ${b.hours} hours a week it states.`;
  const none = b.fresh ? `${teamName(b.fresh.scope, names)} has no history yet (${freshText(b.fresh.n)}). ` : '';
  const more = b.more ? ` Work like it grows while it is built, so this counts ${b.more.p50 ? `about ${times(b.more.p50, 'more part')}` : `up to ${times(b.more.p85, 'more part')}`}.` : '';
  return `${none}${basisSourceSentence(b, names)}${more}`;
}

function basisSourceSentence(b: Basis, names: ReadonlyMap<string, string>): string {
  if (b.group === 'parts') return `It finishes when its last part does, ${b.name}.`;
  if (b.group === 'step') return `Based on how long this step took the ${b.n} earlier times it ran, in copies of ${b.name}.`;
  const size = b.size ? ` of size ${b.size}` : b.scaled ? `, scaled to size ${b.scaled}` : '';
  const whose = b.group === 'scope' ? ` by ${teamName(b.name, names)}` : b.group === 'owner' ? ` by ${names.get(b.name) ?? 'its owner'}` : b.group === 'kind' ? ` of ${b.name}` : '';
  return `Based on how long ${b.n} past item${b.n === 1 ? '' : 's'}${whose}${size} took.`;
}

/** What a team's own forecast rests on: its history, or that it has none yet and what stands in for it. */
export const teamPace = (t: TeamPart): string => (t.measured ? `from its ${t.n} finished items` : t.hours !== undefined ? `no history yet, so from the ${t.hours} hours a week it states` : `no history yet (${freshText(t.n)}), so from like work done elsewhere`);

/** One team's work under a parent, and what its forecast rests on. */
export const teamPartText = (t: TeamPart, names: ReadonlyMap<string, string>): string => `${teamName(t.scope, names)}: ${times(t.parts, 'open part')}, ${teamPace(t)}`;

/** Where an item's lane comes from, in words: its owner's width, and whether anyone has handed its line out. */
export function laneText(f: Pick<ItemForecast, 'lane' | 'line' | 'laneBy' | 'scope'>, names: ReadonlyMap<string, string>): string {
  const n = `${f.lane} item${f.lane === 1 ? '' : 's'}`;
  const which = f.line?.key ? `its line, ${f.line.key},` : 'its line of work under no epic';
  const who = f.laneBy === 'hours' ? `${teamName(f.scope!, names)} works through its hours one item after another` : `${f.laneBy === 'team' ? teamName(f.scope!, names) : 'its owner'} works ${n} at once in its kind`;
  return `${who}${f.line && !f.line.running ? `; ${which} runs nothing yet, so this counts as if it were handed out today` : ''}`;
}

/** An item's forecast in one line, with how often such dates held. */
export function itemForecastText(f: ItemForecast, names: ReadonlyMap<string, string>, hold?: Hold): string {
  const held = holdShort(hold);
  return [`50% by ${f.p50}, 85% by ${f.p85}`, ...(held ? [held] : []), `from ${basisText(f.basis, names)}`, ...(f.line && !f.line.running ? ['as if its line were handed out today'] : []), ...(f.waits.length ? [`after ${f.waits.join(', ')}`] : []), ...(f.outside.length ? [`waits on ${f.outside.join(', ')}, counted from today`] : [])].join('; ');
}

const pathText = (path: readonly PathStep[]): string => path.map((s) => s.key).join(' → ');

/** A milestone's forecast in one line, with how often such dates held. */
export function milestoneForecastText(m: MilestoneForecast, hold?: Hold): string {
  const held = holdShort(hold);
  if (!m.p50 || !m.p85) return m.unforecast.length ? `no forecast: ${m.unforecast.join(', ')} ${m.unforecast.length === 1 ? 'has' : 'have'} none` : 'no forecast: nothing open links toward it';
  const risk = m.date ? (m.atRisk ? `; at risk, its 85th percentile passes ${m.date}` : `; on track for ${m.date} at the 85th percentile`) : '';
  return `50% by ${m.p50}, 85% by ${m.p85}${held ? `; ${held}` : ''}${risk}${m.path.length ? `; critical path ${pathText(m.path)}` : ''}${m.unforecast.length ? `; ${m.unforecast.length} item${m.unforecast.length === 1 ? '' : 's'} with no forecast left out` : ''}`;
}

/** An item's forecast part: the range, where it comes from, its lane, and what it waits on. */
export function itemForecastPart(key: string, f: ItemForecast | undefined, names: ReadonlyMap<string, string>, why: string, hold?: Hold): string {
  const path = `every step before it, across programs, in the order they run: vantage_read ${key}#path`;
  if (!f) return `${key} has no forecast: ${why}\n${path}`;
  return [
    `${key} forecast: 50% by ${f.p50}, 85% by ${f.p85}`,
    `how often it holds: ${holdText(hold)}`,
    `from: ${basisText(f.basis, names)}`,
    ...(f.basis.group === 'parts' ? [] : [`lane: ${laneText(f, names)}`]),
    ...(f.teams ? ['by team, each from its own pace:', ...f.teams.map((t) => `  ${teamPartText(t, names)}`)] : []),
    `waits on: ${f.waits.length ? f.waits.join(', ') : 'nothing open'}${f.outside.length ? `; ${f.outside.join(', ')}, whose end is not known, so it is counted from today` : ''}`,
    `A forecast never sets ${key}'s own dates; set start and end from a person or stated capacity.`,
    path,
  ].join('\n');
}

/** A milestone's forecast part: its range against its date, the critical path, and every item's slack. */
export function milestoneForecastPart(key: string, m: MilestoneForecast | undefined, hold?: Hold): string {
  if (!m) return `${key} has no forecast: it is done or dropped`;
  const lines = [`${key} forecast: ${milestoneForecastText(m)}`, ...(m.p85 ? [`how often it holds: ${holdText(hold)}`] : []), `due: ${m.date ?? 'it has no date'}`];
  if (m.path.length) lines.push('critical path, first to last (finish on median durations, slack in days):', ...m.path.map((s) => `  ${s.key}  ${s.finish}  slack ${s.slack}`));
  const off = m.slack.filter((s) => !m.path.some((p) => p.key === s.key));
  if (off.length) lines.push('off the path:', ...off.slice(0, 30).map((s) => `  ${s.key}  ${s.finish}  slack ${s.slack}`), ...(off.length > 30 ? [`  and ${off.length - 30} more`] : []));
  if (m.unforecast.length) lines.push(`no forecast: ${m.unforecast.join(', ')}`);
  return lines.join('\n');
}

/** A kind's flow, measured on its items alone: all of it, and by owner and agent. */
export async function flowText(db: Db, prefix: string, flow: Flow): Promise<string> {
  const { owner: owners, agent: agents } = flow;
  const names = await ownerNames(db, [...owners.keys()]);
  const agentNames = await agentLabels(db, [...agents.keys()]);
  const by = (m: ReadonlyMap<string, Group>, name: (k: string) => string): string[] => [...m].sort((a, b) => b[1].done - a[1].done).slice(0, 20).map(([k, g]) => `  ${name(k)}: ${groupText(g)}`);
  return [
    `${prefix} flow over the ${flow.days} days to ${flow.to.slice(0, 10)}: ${flow.all.done ? groupText(flow.all) : 'nothing finished'}`,
    ...(owners.size ? ['by owner:', ...by(owners, (k) => names.get(k) ?? 'a person')] : []),
    ...(agents.size ? ['by agent:', ...by(agents, (k) => agentNames.get(k) ?? 'an agent')] : []),
    'Cycle time runs from the first move under way to done; throughput counts items done each week, empty weeks too.',
  ].join('\n');
}
