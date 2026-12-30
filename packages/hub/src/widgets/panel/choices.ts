/**
 * What a panel's builder offers (VAN-5072), as the person building it may
 * read it: the blueprints with how many each holds, one blueprint's fields
 * (its trend fields first for a trend), the resources a search finds, the
 * datasets, the saved queries, the reports, and the hub's own counts. Every Orrery read
 * goes through the person's `for=` (ORY-5021).
 */
import { z } from 'zod';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { orreryQueries } from '../pinned.ts';
import { orreryReports } from '../orrery-report.ts';
import { blueprintOf, readerFor, type Reader } from './orrery.ts';
import { spendScopes } from './spend.ts';
import { METRIC_WORD, VANTAGE_METRICS } from './names.ts';

/** One thing a builder may pick: its id, its name, and what it says beside it. */
export interface Choice {
  readonly id: string;
  readonly title: string;
  readonly hint?: string;
}

export const CHOICE_LISTS = ['blueprints', 'fields', 'entities', 'datasets', 'queries', 'metrics', 'reports', 'scopes'] as const;
export type ChoiceList = (typeof CHOICE_LISTS)[number];

/** The most resources a search offers. */
const FOUND = 20;

const Blueprints = z.object({ blueprints: z.array(z.object({ id: z.string(), title: z.string() }).loose()), counts: z.record(z.string(), z.number()).optional() }).loose();
const Entities = z.object({ entities: z.array(z.object({ key: z.string(), title: z.string().optional() }).loose()) }).loose();
const Datasets = z.object({ datasets: z.array(z.object({ id: z.string(), title: z.string(), range: z.unknown().optional() }).loose()) }).loose();

async function orrery(r: Reader, list: Exclude<ChoiceList, 'queries' | 'metrics' | 'reports' | 'scopes'>, q: Readonly<Record<string, string | undefined>>): Promise<Choice[]> {
  if (list === 'blueprints') {
    const got = Blueprints.parse(await r.call('GET', '/v1/blueprints'));
    return got.blueprints.map((b) => ({ id: b.id, title: b.title, ...(got.counts?.[b.id] !== undefined ? { hint: `${got.counts[b.id]}` } : {}) })).sort((a, b) => a.title.localeCompare(b.title));
  }
  const blueprint = q['blueprint'];
  if (list === 'datasets') return Datasets.parse(await r.call('GET', '/v1/datasets')).datasets.map((d) => ({ id: d.id, title: d.title, ...(d.range ? { hint: 'over time' } : {}) }));
  if (!blueprint) return [];
  if (list === 'fields') {
    const bp = await blueprintOf(r, blueprint);
    const trends = q['type'] === 'trend';
    return bp.fields.filter((f) => !trends || f.type === 'trend').map((f) => ({ id: f.id, title: f.title, hint: f.type }));
  }
  const words = (q['q'] ?? '').trim();
  const got = Entities.parse(await r.call('GET', `/v1/entities?blueprint=${encodeURIComponent(blueprint)}&limit=${FOUND}&fields=title${words ? `&q=${encodeURIComponent(words)}` : ''}`));
  return got.entities.map((e) => ({ id: e.key, title: e.title ?? e.key }));
}

/** One list a builder offers; a hub that reads no catalog offers no Orrery list. */
export async function panelChoices(ctx: AppContext, p: Principal, list: ChoiceList, q: Readonly<Record<string, string | undefined>>): Promise<Choice[]> {
  if (list === 'metrics') return VANTAGE_METRICS.map((m) => ({ id: m, title: METRIC_WORD[m] }));
  if (list === 'scopes') return spendScopes(ctx, p);
  if (list === 'queries') return (await orreryQueries(ctx, p)).map((c) => ({ id: c.id, title: c.title }));
  if (list === 'reports') return orreryReports(ctx, p);
  const r = await readerFor(ctx, p);
  return r ? orrery(r, list, q) : [];
}
