/**
 * The rows a whole-workspace export carries beside the YAML (VAN-3045): a
 * row travels as the JSON the database makes of it, and goes back in by
 * its column names, so a column the table gains travels with no change
 * here. People are carried by email: a row names a person by their id in
 * the hub it left, and the hub it lands in names the same person by
 * another id, or knows no such person.
 */
import type { Db } from '../db/db.ts';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonRow = { [column: string]: Json };

/** The tables an export copies row by row; items go through the store, never through here. */
export type CopiedTable = 'decision_registries' | 'decisions' | 'decision_revisions' | 'decision_links' | 'item_bodies' | 'item_files' | 'comments';

/** Where the export keeps what is not a document, out of the way of every document's folder: a slug has no underscore. */
export const HUB_DIR = '_hub';

/** What became of one thing an import brought: kept with its id, already there, or refused with why. */
export interface KeptLine {
  readonly kind: 'registry' | 'record' | 'item' | 'comment' | 'alias';
  /** Its key or address in the export. */
  readonly name: string;
  readonly status: 'kept' | 'exists' | 'refused';
  readonly why?: string;
}

/** Rows of a table as JSON, without the columns a hub works out for itself. */
export async function rowsOf(db: Db, table: CopiedTable, where: string, params: readonly unknown[]): Promise<JsonRow[]> {
  const rows = await db.query<{ row: JsonRow }>(`select to_jsonb(t) - 'search' - 'org_id' as row from ${table} t where ${where}`, params);
  return rows.map((r) => r.row);
}

const columns = new Map<CopiedTable, ReadonlySet<string>>();

/** Inserts a row by the columns it names that the table has; the rest take the table's defaults. */
export async function insertRow(tx: Db, table: CopiedTable, row: JsonRow): Promise<void> {
  let known = columns.get(table);
  if (!known) {
    known = new Set((await tx.query<{ column_name: string }>('select column_name from information_schema.columns where table_name = $1', [table])).map((c) => c.column_name));
    columns.set(table, known);
  }
  const cols = Object.keys(row).filter((c) => known.has(c) && c !== 'search');
  const list = cols.map((c) => `"${c}"`).join(', ');
  await tx.query(`insert into ${table} (${list}) select ${list} from jsonb_populate_record(null::${table}, $1::jsonb)`, [JSON.stringify(row)]);
}

/** The people an export names: each one's id in the hub it left, by email. */
export type PeopleFile = Record<string, string>;

/** The people of an organization that these rows name, by id, with their email. */
export async function peopleNamed(db: Db, orgId: string, values: readonly Json[]): Promise<PeopleFile> {
  const users = await db.query<{ id: string; email: string | null }>('select id, email from users where org_id = $1', [orgId]);
  const byId = new Map(users.filter((u) => u.email).map((u) => [u.id, u.email!]));
  const out: PeopleFile = {};
  const walk = (v: Json): void => {
    if (typeof v === 'string') {
      const email = byId.get(v);
      if (email) out[v] = email;
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (byId.has(k)) out[k] = byId.get(k)!;
        walk(x);
      }
    }
  };
  values.forEach(walk);
  return out;
}

/**
 * Names each person in the organization an import lands in: an id the
 * export named becomes the id of the person there with the same email. A
 * person the hub does not know is taken out: a field that named them names
 * no one, and a list or a map drops them.
 */
export class People {
  private constructor(private readonly ids: ReadonlyMap<string, string | null>) {}

  static async of(db: Db, orgId: string, file: PeopleFile): Promise<People> {
    const emails = [...new Set(Object.values(file).map((e) => e.toLowerCase()))];
    const found = emails.length ? await db.query<{ id: string; email: string }>('select id, lower(email) as email from users where org_id = $1 and lower(email) = any($2::text[]) and disabled_at is null', [orgId, emails]) : [];
    const byEmail = new Map(found.map((u) => [u.email, u.id]));
    return new People(new Map(Object.entries(file).map(([id, email]) => [id, byEmail.get(email.toLowerCase()) ?? null])));
  }

  /** The same value with each person renamed for this organization. */
  map<T>(value: T): T {
    return this.walk(value) as T;
  }

  private walk(v: unknown): unknown {
    if (typeof v === 'string') return this.ids.has(v) ? this.ids.get(v)! : v;
    if (Array.isArray(v)) return v.filter((x) => typeof x !== 'string' || this.ids.get(x) !== null).map((x) => this.walk(x));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        const key = this.ids.has(k) ? this.ids.get(k) : k;
        if (key === null || key === undefined) continue;
        out[key] = this.walk(x);
      }
      return out;
    }
    return v;
  }
}

/** A value as the JSON it travels as. */
export function toJson(value: object): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

/** Whether any thing, live or gone, holds this id in the hub: an id is never given to two things. */
export async function idTaken(db: Db, id: string): Promise<boolean> {
  return (await db.query('select 1 as x from things where id = $1', [id])).length > 0;
}
