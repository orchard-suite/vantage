/**
 * Every read model the hub keeps (VAN-3123), in the order a worker folds
 * them: the teller first, so a page hears of a change soonest.
 */
import { teller } from '../tracking/feed-teller.ts';
import { kindCounts } from './kind-counts.ts';
import { openLeaves } from './open-leaves.ts';
import { placeWork } from './place-work.ts';
import { desks } from './desk.ts';
import { insights } from '../insights/queue.ts';
import { eventKeys } from './event-keys.ts';
import { agentActs } from './agent-acts.ts';
import { eventTallies } from './event-tallies.ts';
import { actorEvents } from './actor-events.ts';
import { personEvents } from './person-events.ts';
import { stageEntries } from './stage-entries.ts';
import { steps } from '../tracking/step-wake.ts';
import { itemFacts } from '../tracking/item-facts.ts';
import { runNews } from '../floor/news.ts';
import { programCells } from '../program/cells.ts';
import { chats } from './chats.ts';
import { countsLag } from '../analytics/count.ts';
import type { Meter } from '@opentelemetry/api';
import type { Db } from '../db/db.ts';
import { hubMeter } from '../metrics.ts';
import { lags, type Lag, type Model } from './model.ts';

export const MODELS: readonly Model[] = [teller, kindCounts, openLeaves, placeWork, desks, insights, eventKeys, agentActs, eventTallies, actorEvents, personEvents, stageEntries, steps, itemFacts, programCells, runNews, chats];

/** How far behind the feed each table kept from it is: every read model, and the counted facts, which a pass of their own keeps. */
export async function feedLags(db: Db): Promise<Lag[]> {
  return [...(await lags(db, MODELS)), await countsLag(db)];
}

/** Reports each model's lag behind the feed, and the Desks that wait to be built, read at each export. */
export function observeModels(db: Db, meter: Meter = hubMeter()): void {
  meter.createObservableGauge('vantage.model.lag', { unit: 's', description: 'Age of the oldest feed event a read model has not folded, by model.' }).addCallback(async (r) => {
    for (const l of (await feedLags(db).catch(() => undefined)) ?? []) r.observe(l.seconds, { model: l.model });
  });
  meter.createObservableGauge('vantage.model.behind', { description: 'Feed positions a read model has not folded, by model.' }).addCallback(async (r) => {
    for (const l of (await feedLags(db).catch(() => undefined)) ?? []) r.observe(l.behind, { model: l.model });
  });
  meter.createObservableGauge('vantage.model.desks_wanted', { description: 'People whose Inbox row waits to be built.' }).addCallback(async (r) => {
    const rows = await db.query<{ n: string }>('select count(*)::text as n from desk_wanted').catch(() => undefined);
    if (rows) r.observe(Number(rows[0]?.n ?? '0'));
  });
}
