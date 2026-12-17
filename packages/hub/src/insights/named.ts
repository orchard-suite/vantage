/**
 * The hub writes an insight's title for a person new to the program
 * (VAN-0023): every item or record its detector names by key is named by
 * its own title, which a newcomer can read, and a key the hub cannot find
 * stays as it is.
 */
import type { Db } from '../db/db.ts';
import { keysIn } from '../writing/title.ts';

/** The most of a named title one insight title quotes. */
const NAME_MAX = 48;

const quoted = (title: string): string => `"${title.length > NAME_MAX ? `${title.slice(0, NAME_MAX - 3).trimEnd()}...` : title}"`;

export async function namedTitle(db: Db, orgId: string, title: string): Promise<string> {
  const keys = keysIn(title);
  if (!keys.length) return title;
  const rows = await db.query<{ key: string; title: string }>(
    `select key, title from items where org_id = $1 and key = any($2::text[])
     union all
     select g.prefix || '-' || lpad(d.number::text, 4, '0') as key, d.title from decisions d join decision_registries g on g.id = d.registry_id
      where d.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[])`,
    [orgId, keys],
  );
  const names = new Map(rows.map((r) => [r.key, quoted(r.title)]));
  return title.replace(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g, (k) => names.get(k) ?? k);
}
