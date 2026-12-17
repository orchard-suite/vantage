/**
 * Orchestrate as text (VAN-3126, VAN-3180), `<workspace>#orchestrate`: a
 * lane per program, each with its open work and the items drawn in it,
 * and the read that opens a lane, then the plan's gaps. `#orchestrate` is
 * Mine (Ours for a space), `#orchestrate:ours` a person's programs' plan,
 * `#orchestrate:everything` the whole plan, and `:<lane>` after any opens
 * one lane. `#map`, its old name, reads the
 * same.
 */
import type { RoadmapItem } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { MAP_DAYS, mapModeOf, mapOf, type MapData, type MapMode } from '../tracking/scope-map.ts';
import { MAP_PART } from './address.ts';

const WORD: Record<MapMode, string> = { mine: 'Mine', ours: 'Ours', everything: 'Everything' };

/** The most item lines a map answers; an opened lane answers more. */
const LINES = 120;
const OPEN_LINES = 300;

/** A part's mode and lane: `map`, `map:everything`, `map:everything:retail`. */
export function mapPart(part: string): { readonly mode: MapMode; readonly open?: string } {
  const m = MAP_PART.exec(part);
  if (!m) throw badRequest(`${part} is not Orchestrate; read #orchestrate, #orchestrate:ours, #orchestrate:everything, or any with :<lane> after it`);
  return { mode: mapModeOf(m[1]), ...(m[2] ? { open: m[2] } : {}) };
}

/** When an item lands or landed, in words. */
function when(i: RoadmapItem): string {
  if (i.ended) return `done ${i.ended} (${i.endedBy ?? 'proof'})`;
  const plan = i.planned ? `plan ${i.planned.start ?? '?'}..${i.planned.end ?? '?'}` : '';
  const fc = i.forecast ? `likely ${i.forecast.p50}, 85% by ${i.forecast.p85}` : '';
  return [plan, fc].filter(Boolean).join(', ') || 'no date, no forecast';
}

function itemLine(i: RoadmapItem, waiting: ReadonlySet<string>): string {
  const facts = [
    i.parts.total ? `parts ${i.parts.done}/${i.parts.total}` : '',
    i.waitsOn.length ? `waits on ${i.waitsOn.join(', ')}` : '',
    i.run ? `agent at work: ${i.run}` : '',
    waiting.has(i.key) ? 'waits on you' : '',
    i.owner ? `owner ${i.owner}` : '',
    ...(i.facts ?? []).filter((f) => f !== 'blocked'),
    ...(i.gaps ?? []).map((g) => `gap: ${g}`),
  ].filter(Boolean);
  return `  ${i.key}  ${i.stateText}  ${i.short ?? i.title}  ${when(i)}${facts.length ? `  ${facts.join('  ')}` : ''}`;
}

/** The map of a space as text, for an agent. */
export async function mapText(ctx: AppContext, p: Principal, slug: string, part: string): Promise<string> {
  return mapLines(await mapOf(ctx, p, slug, mapPart(part)), slug);
}

export function mapLines(m: MapData, slug: string): string {
  const person = m.whose.kind === 'person';
  const word = WORD[m.mode];
  const base = `${slug}#orchestrate${m.mode === 'mine' || (!person && m.mode === 'ours') ? '' : `:${m.mode}`}`;
  const plan = m.mode === 'everything' || (person && m.mode === 'ours');
  const waiting = new Set(m.waiting);
  const per = m.open ? OPEN_LINES : Math.max(1, Math.min(8, Math.floor(LINES / Math.max(1, m.lanes.length))));
  const out = [
    `${m.whose.kind === 'person' ? 'Orchestrate' : `Orchestrate for ${m.whose.name}`}, ${word}: ${m.items.length} items in ${m.lanes.length} lanes, finished work from the last ${MAP_DAYS} days behind ${m.today}.${plan && !m.open ? ' Top initiatives only; open a lane for every level.' : ''}`,
    ...(m.waiting.length ? [`${m.waiting.length} wait on you to act: ${m.waiting.join(', ')}.`] : []),
  ];
  for (const lane of m.lanes) {
    const items = m.items.filter((i) => i.lane === lane.id);
    out.push('', `${lane.text} (${lane.id}): ${lane.drawn} drawn, ${lane.work} open items of any kind${lane.drawn === 0 && lane.work > 0 && plan ? '; work with no initiative over it' : ''}`);
    out.push(...items.slice(0, per).map((i) => itemLine(i, waiting)));
    if (items.length > per) out.push(`  ${items.length - per} more. more: vantage_read ${base}:${lane.id}`);
  }
  if (m.gaps?.length) out.push('', `${m.gaps.length} gaps in the plan:`, ...m.gaps.map((g) => `  ${g.kind}  ${g.key}  ${g.title}: ${g.why}`));
  if (m.more) out.push('', `${m.more} more items past the cap; open a lane: vantage_read ${base}:<lane>`);
  const others = (person ? (['mine', 'ours', 'everything'] as const) : (['ours', 'everything'] as const)).filter((o) => o !== m.mode).map((o) => `${slug}#orchestrate${o === 'mine' || (!person && o === 'ours') ? '' : `:${o}`}`);
  out.push('', `read one: vantage_read <key>; the other modes: vantage_read ${others.join(' or ')}`);
  return out.join('\n');
}
