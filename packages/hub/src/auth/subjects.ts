/** Whom a change to who may do a thing names: a person by address, or a team as `team:<slug>`. */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { normalAddress } from './address.ts';
import { holdersOf } from './people.ts';

export interface Subject {
  readonly kind: 'user' | 'team';
  readonly id: string;
}

/** The subject a change names. `first` says what to do about a person who has not signed in. */
export async function subjectOf(tx: Db, orgId: string, ref: string, first: string): Promise<Subject> {
  if (ref.startsWith('team:')) {
    const team = await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and slug = $2', [orgId, ref.slice(5)]);
    if (!team) throw badRequest(`${ref}: no such team`);
    return { kind: 'team', id: team.id };
  }
  const address = normalAddress(ref);
  if (!address) throw badRequest(`${ref} is not an email address or team:<slug>`);
  const held = (await holdersOf(tx, orgId, [address])).get(address);
  if (!held) throw badRequest(`${ref} has not signed in here yet; ${first}`);
  return { kind: 'user', id: held.userId };
}
