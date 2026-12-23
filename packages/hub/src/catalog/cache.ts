/**
 * What the catalog holds of one organization, as the hub last sent it
 * (`catalog_entities`): each entity with the part it was built in, the
 * thing it was built from, and a digest of what was sent. A push builds a
 * part again and compares by digest, so it sends only what moved, names
 * what is gone, and can send everything again from here without building it.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import type { Fault } from '../tracking/mover.ts';
import type { Entity, Row } from './inventory.ts';
import type { Section } from './sections.ts';

/** How many rows one write of the cache carries. */
const WRITE = 500;

/** A value as JSON with every object's keys in order, so the same entity digests the same however it was put together. */
function canonical(v: unknown): string {
  if (v && typeof v === 'object' && 'toJSON' in v && typeof v.toJSON === 'function') return canonical(v.toJSON());
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** The sender's fingerprint of an entity, as the catalog keeps it beside a write (a sighting names an entity by it). */
export const digestOf = (e: Entity): string => `sha256:${createHash('sha256').update(canonical(e)).digest('hex')}`;

/** An entity's place in the cache: one per kind and key. */
export const placeOf = (e: Pick<Entity, 'blueprint' | 'key'>): string => `${e.blueprint}\n${e.key}`;

/** One entity as the cache keeps it, without its body. */
export interface Kept {
  readonly blueprint: string;
  readonly key: string;
  readonly section: Section;
  readonly ref: string;
  readonly workspace_id: string | null;
  readonly fault: Fault | null;
  readonly digest: string;
}

/** A part to read: whole, or only the things named. */
export interface Part {
  readonly section: Section;
  readonly refs?: readonly string[];
}

/** What the cache holds of these parts, or of everything. */
export async function keptOf(db: Db, orgId: string, parts: readonly Part[] | 'all'): Promise<Kept[]> {
  const cols = 'blueprint, key, section, ref, workspace_id, fault, digest';
  if (parts === 'all') return db.query<Kept>(`select ${cols} from catalog_entities where org_id = $1`, [orgId]);
  const whole = parts.filter((p) => !p.refs).map((p) => p.section);
  const named = parts.filter((p) => p.refs?.length);
  if (!whole.length && !named.length) return [];
  return db.query<Kept>(
    `select ${cols} from catalog_entities where org_id = $1 and (section = any($2::text[]) or (section, ref) in (select * from unnest($3::text[], $4::text[])))`,
    [orgId, whole, named.flatMap((p) => p.refs!.map(() => p.section)), named.flatMap((p) => [...p.refs!])],
  );
}

/** Whether the cache holds anything of the organization: with nothing, a push builds and sends everything. */
export async function anyKept(db: Db, orgId: string): Promise<boolean> {
  return (await db.query<{ any: boolean }>('select exists (select 1 from catalog_entities where org_id = $1) as any', [orgId]))[0]?.any === true;
}

/** The bodies of the entities named, as they were last sent. */
export async function bodiesOf(db: Db, orgId: string, places: readonly Pick<Entity, 'blueprint' | 'key'>[] | 'all'): Promise<Map<string, Entity>> {
  const rows =
    places === 'all'
      ? await db.query<{ entity: Entity }>('select entity from catalog_entities where org_id = $1', [orgId])
      : places.length
        ? await db.query<{ entity: Entity }>('select entity from catalog_entities where org_id = $1 and (blueprint, key) in (select * from unnest($2::text[], $3::text[]))', [orgId, places.map((p) => p.blueprint), places.map((p) => p.key)])
        : [];
  return new Map(rows.map((r) => [placeOf(r.entity), r.entity]));
}

/** A row as a push keeps it, with the part it was built in and its digest. */
export interface Fresh extends Row {
  readonly section: Section;
  readonly digest: string;
}

/** Keeps what a push sent and drops what it named gone, in one transaction. */
export async function keep(db: Db, orgId: string, sent: readonly Fresh[], gone: readonly Pick<Entity, 'blueprint' | 'key'>[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (let i = 0; i < gone.length; i += WRITE) {
      const part = gone.slice(i, i + WRITE);
      await tx.query('delete from catalog_entities where org_id = $1 and (blueprint, key) in (select * from unnest($2::text[], $3::text[]))', [orgId, part.map((g) => g.blueprint), part.map((g) => g.key)]);
    }
    for (let i = 0; i < sent.length; i += WRITE) {
      const part = sent.slice(i, i + WRITE).map((r) => ({ blueprint: r.entity.blueprint, key: r.entity.key, section: r.section, ref: r.ref, workspace_id: r.workspace ?? null, fault: r.fault ?? null, digest: r.digest, entity: r.entity }));
      await tx.query(
        `insert into catalog_entities (org_id, blueprint, key, section, ref, workspace_id, fault, digest, entity)
           select $1, x.blueprint, x.key, x.section, x.ref, x.workspace_id, x.fault, x.digest, x.entity from jsonb_to_recordset($2::jsonb) as x(blueprint text, key text, section text, ref text, workspace_id text, fault text, digest text, entity jsonb)
         on conflict (org_id, blueprint, key) do update set section = excluded.section, ref = excluded.ref, workspace_id = excluded.workspace_id, fault = excluded.fault, digest = excluded.digest, entity = excluded.entity`,
        [orgId, JSON.stringify(part)],
      );
    }
  });
}
