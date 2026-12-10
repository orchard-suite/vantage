/**
 * Sprout's personas (VAN-5046): named voices an organization's admins keep.
 * A persona's text is a layer (layers.ts), every version kept; here is the
 * rest of it, which changes no text and runs no check: whether it is on,
 * and which teams it is open to. A hub has one persona named `default`
 * before any admin writes one, on and open to everyone.
 */
import type { Db } from '../db/db.ts';

/** A persona's name: lowercase words joined by hyphens. */
export const PERSONA_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** The persona every hub has. */
export const DEFAULT_PERSONA = 'default';

export interface PersonaRow {
  readonly name: string;
  /** Turned on: conversations may follow it. */
  readonly active: boolean;
  /** The team workspaces it is open to, by id; empty is everyone. */
  readonly teams: readonly string[];
}

const IMPLICIT: PersonaRow = { name: DEFAULT_PERSONA, active: true, teams: [] };

/** Every persona of an organization, by name, `default` among them. */
export async function personas(db: Db, orgId: string): Promise<PersonaRow[]> {
  const rows = await db.query<PersonaRow>('select name, active, teams from sprout_personas where org_id = $1 order by name', [orgId]);
  return rows.some((r) => r.name === DEFAULT_PERSONA) ? rows : [IMPLICIT, ...rows];
}

/** One persona; `default` always answers. */
export async function persona(db: Db, orgId: string, name: string): Promise<PersonaRow | undefined> {
  const row = (await db.query<PersonaRow>('select name, active, teams from sprout_personas where org_id = $1 and name = $2', [orgId, name]))[0];
  return row ?? (name === DEFAULT_PERSONA ? IMPLICIT : undefined);
}

/** Makes a persona, or sets whether it is on and which teams it is open to. */
export async function keepPersona(db: Db, orgId: string, row: PersonaRow): Promise<void> {
  await db.query(
    `insert into sprout_personas (org_id, name, active, teams) values ($1, $2, $3, $4::text[])
      on conflict (org_id, name) do update set active = excluded.active, teams = excluded.teams, updated_at = now()`,
    [orgId, row.name, row.active, [...row.teams]],
  );
}

/** Whether a person may follow a persona: it is on, and open to everyone or to a team of theirs. */
export function openTo(row: PersonaRow, teams: ReadonlySet<string>): boolean {
  return row.active && (row.teams.length === 0 || row.teams.some((t) => teams.has(t)));
}
