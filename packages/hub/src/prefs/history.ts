/**
 * Every version of a person's own layer (VAN-5081 point 7): their standing
 * instructions, their facts, and their Sprout cards (VAN-5096). The live value stays in person_prefs; each
 * change adds a version here, in the same transaction. The person can read
 * any version and go back to it, except to one over STANDING_MAX, which is
 * view only. The original is what their own instruction file held when the
 * Vantage plugin first brought it in.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { CardsSchema } from '../cards/schema.ts';
import { CARDS, cardText, FORM_START } from '../cards/fields.ts';
import { STANDING_MAX, type PrefName } from './model.ts';

/** The preferences whose every version is kept. */
export const VERSIONED = ['sprout.instructions', 'person.facts', 'sprout.cards'] as const satisfies readonly PrefName[];
export type VersionedName = (typeof VERSIONED)[number];
export const isVersioned = (name: string): name is VersionedName => (VERSIONED as readonly string[]).includes(name);

/** What made a version: `agent` is Sprout, in a conversation its person was in, when they asked; `admin` is an admin, or the directory, that filled in what the person had left blank. */
export type VersionVia = 'save' | 'import' | 'restore' | 'clear' | 'agent' | 'admin';

export interface PrefVersion {
  readonly version: number;
  readonly via: VersionVia;
  readonly original: boolean;
  /** False for an original kept aside because the person had saved their own. */
  readonly applied: boolean;
  readonly size: number;
  readonly at: string;
}

interface Row {
  readonly version: number;
  readonly value: unknown;
  readonly via: VersionVia;
  readonly original: boolean;
  readonly applied: boolean;
  readonly created_at: Date;
}

/** How long a value is, in characters, as the person reads it. */
export const sizeOf = (value: unknown): number => (typeof value === 'string' ? value.length : JSON.stringify(value ?? null).length);

/** The text a value of instructions holds; facts read as their lines, and cards as the words they write. */
export function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((f) => (f && typeof f === 'object' ? `${String((f as { label?: unknown }).label ?? '')}: ${String((f as { value?: unknown }).value ?? '')}` : String(f))).join('\n');
  const cards = CardsSchema.safeParse(value);
  if (cards.success) return CARDS.map((c) => cardText(c, cards.data[c.id], FORM_START)).filter(Boolean).join('\n\n');
  return '';
}

/** Whether a version may become live again: an instruction text over STANDING_MAX is view only. */
export const restorable = (name: VersionedName, value: unknown): boolean => name !== 'sprout.instructions' || sizeOf(value) <= STANDING_MAX;

const view = (r: Row): PrefVersion => ({ version: r.version, via: r.via, original: r.original, applied: r.applied, size: sizeOf(r.value), at: r.created_at.toISOString() });

async function lock(tx: Db, userId: string, name: VersionedName): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`person-pref:${userId}:${name}`]);
}

/** The newest version that was live, and the next number. */
async function head(tx: Db, userId: string, name: VersionedName): Promise<{ live: unknown; next: number }> {
  const rows = await tx.query<{ version: number; value: unknown; applied: boolean }>('select version, value, applied from person_pref_versions where user_id = $1 and name = $2 order by version desc', [userId, name]);
  return { live: rows.find((r) => r.applied)?.value, next: (rows[0]?.version ?? 0) + 1 };
}

/** Adds a version for a value just made live, inside the transaction that made it; a value the same as the live one adds none. */
export async function recordVersion(tx: Db, userId: string, name: VersionedName, value: unknown, via: VersionVia): Promise<void> {
  await lock(tx, userId, name);
  const h = await head(tx, userId, name);
  if (h.live !== undefined && JSON.stringify(h.live) === JSON.stringify(value)) return;
  await tx.query('insert into person_pref_versions (id, user_id, name, version, value, via) values ($1, $2, $3, $4, $5::jsonb, $6)', [`ppv_${randomId()}`, userId, name, h.next, JSON.stringify(value), via]);
}

/** Every version of one of a person's own, newest first. */
export async function versions(db: Db, userId: string, name: VersionedName, limit = 100): Promise<PrefVersion[]> {
  const rows = await db.query<Row>('select version, value, via, original, applied, created_at from person_pref_versions where user_id = $1 and name = $2 order by version desc limit $3', [userId, name, limit]);
  return rows.map(view);
}

/** One version and its value. */
export async function versionOf(db: Db, userId: string, name: VersionedName, version: number): Promise<(PrefVersion & { readonly value: unknown }) | undefined> {
  const r = (await db.query<Row>('select version, value, via, original, applied, created_at from person_pref_versions where user_id = $1 and name = $2 and version = $3', [userId, name, version]))[0];
  return r ? { ...view(r), value: r.value } : undefined;
}

/** The person's original, when their file was ever brought in. */
export async function originalOf(db: Db, userId: string): Promise<PrefVersion | undefined> {
  const r = (await db.query<Row>('select version, value, via, original, applied, created_at from person_pref_versions where user_id = $1 and original', [userId]))[0];
  return r ? view(r) : undefined;
}

export type Imported = { readonly kept: 'live' | 'aside'; readonly version: number; readonly size: number } | { readonly kept: 'already' };

/**
 * Brings a person's own instruction file in, once (VAN-5081 point 3). With
 * no standing instructions of theirs, the text becomes them, whole even
 * over STANDING_MAX (point 4). With their own already saved, it is kept
 * aside as the original only, to read and copy from. A second import
 * changes nothing.
 */
export async function importStanding(db: Db, userId: string, text: string): Promise<Imported> {
  return db.transaction(async (tx) => {
    await lock(tx, userId, 'sprout.instructions');
    if ((await tx.query('select 1 from person_pref_versions where user_id = $1 and original', [userId])).length) return { kept: 'already' } as const;
    const own = (await tx.query<{ value: unknown }>("select value from person_prefs where user_id = $1 and name = 'sprout.instructions'", [userId]))[0]?.value;
    const live = typeof own === 'string' && own.trim() !== '';
    const { next } = await head(tx, userId, 'sprout.instructions');
    await tx.query("insert into person_pref_versions (id, user_id, name, version, value, via, original, applied) values ($1, $2, 'sprout.instructions', $3, $4::jsonb, 'import', true, $5)", [`ppv_${randomId()}`, userId, next, JSON.stringify(text), !live]);
    if (!live) await tx.query("insert into person_prefs (user_id, name, value) values ($1, 'sprout.instructions', $2::jsonb) on conflict (user_id, name) do update set value = excluded.value, updated_at = now()", [userId, JSON.stringify(text)]);
    return { kept: live ? 'aside' : 'live', version: next, size: text.length } as const;
  });
}
