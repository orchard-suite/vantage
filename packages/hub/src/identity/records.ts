/**
 * The resolver's form for records, many at once (VAN-3045): a document
 * that cites fifty records costs three queries, not a hundred. A number a
 * record held before it moved still finds it, as an alias.
 */
import { parseDecisionRef } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { PLACED, type PlacedRow } from '../decisions/repo.ts';
import { once } from '../load/loader.ts';

/** A record a citation found, and whether the citation is a number the record held before it moved. */
export interface Resolved {
  readonly row: PlacedRow;
  readonly alias: boolean;
}

/**
 * The record each citation names: SHOP-2001 by prefix and number, adr:<ULID> by id, and ADR-2001
 * only within `home`, the id of the registry the citing text belongs to. The map holds the
 * citations that found a record.
 */
export async function resolveRecords(db: Db, orgId: string, texts: readonly string[], home?: string): Promise<Map<string, Resolved>> {
  // Read once a request: a record page resolves the same citations for each part it draws.
  return new Map(await once(`records:resolved\n${orgId}\n${home ?? ''}\n${[...new Set(texts)].sort().join('\n')}`, ['decisions', 'decision_registries', 'thing_aliases'], () => readRecords(db, orgId, texts, home)));
}

async function readRecords(db: Db, orgId: string, texts: readonly string[], home?: string): Promise<Map<string, Resolved>> {
  const out = new Map<string, Resolved>();
  const machine = new Map<string, string[]>();
  // The registry each citation looks in, by prefix or (for a local number) by id, and its number.
  const numbered = new Map<string, { match: 'prefix' | 'id'; key: string; number: number; texts: string[] }>();
  for (const text of new Set(texts)) {
    const ref = parseDecisionRef(text);
    if (!ref) continue;
    if (ref.kind === 'machine') {
      machine.set(ref.id, [...(machine.get(ref.id) ?? []), text]);
      continue;
    }
    if (ref.kind === 'local' && !home) continue;
    const [match, key] = ref.kind === 'local' ? (['id', home!] as const) : (['prefix', ref.prefix] as const);
    const k = `${match}\0${key}\0${ref.number}`;
    const entry = numbered.get(k) ?? { match, key, number: ref.number, texts: [] };
    entry.texts.push(text);
    numbered.set(k, entry);
  }
  if (machine.size) {
    for (const row of await db.query<PlacedRow>(`${PLACED} where d.org_id = $1 and d.id = any($2::text[])`, [orgId, [...machine.keys()]])) for (const t of machine.get(row.id) ?? []) out.set(t, { row, alias: false });
  }
  for (const match of ['prefix', 'id'] as const) {
    const wanted = [...numbered.values()].filter((e) => e.match === match);
    if (!wanted.length) continue;
    const byPlace = (key: string, number: number) => wanted.find((e) => e.key === key && e.number === number);
    const live = await db.query<PlacedRow & { q_key: string; q_number: number }>(
      `${PLACED.replace('select d.*', 'select d.*, q.key as q_key, q.number as q_number')} join unnest($2::text[], $3::int[]) as q(key, number) on r.${match} = q.key and d.number = q.number where d.org_id = $1`,
      [orgId, wanted.map((e) => e.key), wanted.map((e) => e.number)],
    );
    for (const { q_key, q_number, ...row } of live) for (const t of byPlace(q_key, q_number)?.texts ?? []) out.set(t, { row, alias: false });
    const rest = wanted.filter((e) => !out.has(e.texts[0]!));
    if (!rest.length) continue;
    const moved = await db.query<PlacedRow & { q_key: string; q_number: number }>(
      `${PLACED.replace('select d.*', 'select d.*, q.key as q_key, q.number as q_number')}
         join thing_aliases a on a.thing_id = d.id and a.kind = 'record'
         join decision_registries ar on ar.id = a.home_id
         join unnest($2::text[], $3::int[]) as q(key, number) on ar.${match} = q.key and a.name = q.number::text
        where d.org_id = $1`,
      [orgId, rest.map((e) => e.key), rest.map((e) => e.number)],
    );
    for (const { q_key, q_number, ...row } of moved) for (const t of byPlace(q_key, q_number)?.texts ?? []) if (!out.has(t)) out.set(t, { row, alias: true });
  }
  return out;
}

export async function resolveRecord(db: Db, orgId: string, text: string, home?: string): Promise<Resolved | undefined> {
  return (await resolveRecords(db, orgId, [text], home)).get(text);
}
