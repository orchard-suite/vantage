/**
 * A goal's measure (VAN-3085). A person or an agent sets the value with a
 * note; a source measure follows a counted fact of one of its workspace's
 * connectors, named in `reads` as `<connector>:<entity>#<fact>`, the
 * entity form a bound box uses. Either way the value is a `measured`
 * event, the only event that sets `current`.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { observedModel, type SourceRow } from '../sources/repo.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { isGoal, measureShare, parseReads, valueText } from './goal.ts';
import type { KindRow } from './kinds.ts';
import { HUB, append, stateById } from './store.ts';
import { NOTE_MAX, type ItemState, type LabelValue } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { itemTransaction, lockItems } from './feed.ts';

/** The line a measure answers: the value, and how far it is toward the target. */
function measuredLine(key: string, value: number, labels: Readonly<Record<string, LabelValue>>): string {
  const unit = typeof labels['unit'] === 'string' ? labels['unit'] : undefined;
  const share = measureShare({ ...labels, current: value });
  const target = typeof labels['target'] === 'number' ? labels['target'] : undefined;
  return `${key} measured ${valueText(value, unit)}${target !== undefined ? ` toward ${valueText(target, unit)}` : ''}${share !== undefined ? ` (${Math.round(share * 100)}% of the way)` : ''}`;
}

/** Sets a goal's value by hand, with a note that says why. A goal whose measure reads a source takes its value from there. */
export async function measure(ctx: AppContext, p: Principal, ref: string, input: { value: number; note?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  if (!isGoal(f.kind.definition)) throw badRequest(`${f.item.key} is not a goal; a measure sets the value of an item of a kind built on base: goal`);
  if (f.item.labels['measure'] === 'source') throw badRequest(`${f.item.key} reads its value from ${String(f.item.labels['reads'] ?? 'a source')}; set labels.measure to manual to measure it by hand`);
  if (!Number.isFinite(input.value)) throw badRequest('a measure is a number');
  const note = input.note?.trim();
  if (note && note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a measure's note is at most ${NOTE_MAX} characters`));
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    if (s.labels['current'] === input.value && !note) return { events: [], line: `unchanged: ${s.key} stands at ${input.value} already`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    return { events: [{ id: s.id, data: { type: 'measured', value: input.value, ...(note ? { note } : {}) } }], line: measuredLine(s.key, input.value, s.labels), key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}

/** A fact as a number, when it is one. */
function numberOf(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  if (Array.isArray(v)) return v.length;
  return undefined;
}

/**
 * Measures every goal in a connector's workspace whose measure reads it,
 * from the model the connector just stored: a fact that changed is a
 * `measured` event by the hub, naming where it was read. A fact that is
 * gone or not a number measures nothing. Answers the keys measured.
 */
export async function measureFromSource(ctx: AppContext, source: Pick<SourceRow, 'id' | 'org_id' | 'workspace_id' | 'slug'>, only?: readonly string[]): Promise<string[]> {
  const goals = await ctx.db.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.workspace_id = $2 and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal'
        and i.labels ->> 'measure' = 'source' and i.labels ->> 'reads' like $3 and i.class not in ('done', 'parked')${only ? ' and i.id = any($4::text[])' : ''}`,
    only ? [source.org_id, source.workspace_id, `${source.slug}:%`, [...only]] : [source.org_id, source.workspace_id, `${source.slug}:%`],
  );
  if (!goals.length) return [];
  const { model } = await observedModel(ctx.db, source.id);
  return measureGoals(ctx.db, source.org_id, goals.map((g) => g.id), (reads) => {
    const r = parseReads(reads);
    return r.connector === source.slug ? numberOf(model.entities[r.entity]?.facts[r.fact]) : undefined;
  });
}

/** Measures one goal from its source now, when its `reads` was just set; nothing when its connector holds no such fact yet. */
export async function measureNow(ctx: AppContext, item: Pick<ItemState, 'id' | 'workspaceId' | 'labels'>): Promise<string[]> {
  const reads = item.labels['reads'];
  if (item.labels['measure'] !== 'source' || typeof reads !== 'string') return [];
  const source = await maybe<SourceRow>(ctx.db, 'select * from sources where workspace_id = $1 and slug = $2', [item.workspaceId, parseReads(reads).connector]);
  return source ? measureFromSource(ctx, source, [item.id]) : [];
}

async function measureGoals(db: Db, orgId: string, ids: readonly string[], valueOf: (reads: string) => number | undefined): Promise<string[]> {
  return itemTransaction(db, async (tx) => {
    const measured: string[] = [];
    await lockItems(tx, ids);
    for (const id of ids) {
      const s = await stateById(tx, id, true);
      const reads = s?.labels['reads'];
      if (!s || typeof reads !== 'string' || s.labels['measure'] !== 'source') continue;
      let value: number | undefined;
      try {
        value = valueOf(reads);
      } catch {
        continue;
      }
      if (value === undefined || s.labels['current'] === value) continue;
      const kind = (await maybe<KindRow>(tx, 'select * from item_kinds where id = $1', [s.kindId]))!;
      const members = await membersOf(tx, orgId, kind.definition);
      await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'measured', value, from: reads }, actor: HUB, key: undefined, answer: measuredLine(s.key, value, s.labels), named: (x) => namedBy(kind.definition, x, members) });
      measured.push(s.key);
    }
    return measured;
  });
}
