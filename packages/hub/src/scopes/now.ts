/**
 * The scope an id names now (ORC-1029). A catalog may give a scope a new
 * id, and the hub then moves everything it keeps under the old one
 * (`moved.ts`). What is kept outside the hub is not moved: a link someone
 * saved, a pin, another product's setting. Every door that takes a scope's
 * id from outside reads it through `scopeNow`, so an old id keeps
 * answering as the scope it became. An id the tree holds is itself.
 */
import { maybe, type Db } from '../db/db.ts';
import { ESTATE, PAIR } from '../standards/model.ts';

export async function scopeNow(db: Db, orgId: string, id: string): Promise<string> {
  const row = await maybe<{ became: string }>(db, 'select m.became from scope_moves m where m.org_id = $1 and m.was = $2 and not exists (select 1 from scopes s where s.org_id = m.org_id and s.id = m.was)', [orgId, id]);
  return row?.became ?? id;
}

/** The same for a standard's name: the estate, a scope, or a binding's owner and program, with the edition it names kept. */
export async function standardNow(db: Db, orgId: string, name: string): Promise<string> {
  const m = /^(.+?)(@\d+)?$/.exec(name);
  if (!m) return name;
  const at = m[1]!.indexOf(PAIR);
  const side = async (id: string): Promise<string> => (id === ESTATE || id === '' ? id : scopeNow(db, orgId, id));
  const now = at < 0 ? await side(m[1]!) : `${await side(m[1]!.slice(0, at))}${PAIR}${await side(m[1]!.slice(at + 1))}`;
  return `${now}${m[2] ?? ''}`;
}
