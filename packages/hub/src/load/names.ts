/**
 * The names a person reads for the ids the ledger keeps (VAN-3107): a
 * caller or a source (work.ts names them), and a workspace. Read when a view
 * is drawn, never stored, so a rename shows at once.
 */
import type { AppContext } from '../context.ts';

export interface Labels {
  of(id: string): string;
}

const FIXED: Record<string, string> = { anonymous: 'Not signed in', people: 'People', agents: 'Agents', hub: 'The hub' };

/** The names of every id given, read in one pass per kind of id. */
export async function labels(ctx: AppContext, ids: readonly string[]): Promise<Labels> {
  const want = (prefix: string) => [...new Set(ids.filter((i) => i.startsWith(prefix)).map((i) => i.slice(prefix.length)))];
  const db = ctx.dbRead;
  const people = [...new Set([...want('person:'), ...want('agent-of:')])];
  const [users, agents, tokens, clients, sources] = await Promise.all([
    people.length ? db.query<{ id: string; name: string }>('select id, coalesce(display_name, email, subject) as name from users where id = any($1)', [people]) : [],
    want('agent:').length ? db.query<{ id: string; name: string; person: string | null }>('select a.id, a.name, coalesce(u.display_name, u.email) as person from agents a left join users u on u.id = a.user_id where a.id = any($1)', [want('agent:')]) : [],
    want('token:').length ? db.query<{ id: string; name: string }>('select id, name from tokens where id = any($1)', [want('token:')]) : [],
    want('client:').length ? db.query<{ id: string; names: string[] }>('select client_id as id, array_agg(name order by name) as names from sources where client_id = any($1) group by client_id', [want('client:')]) : [],
    want('connector:').length ? db.query<{ id: string; name: string }>('select id, name from sources where id = any($1)', [want('connector:')]) : [],
  ]);
  const user = new Map(users.map((u) => [u.id, u.name]));
  const map = new Map<string, string>();
  for (const a of agents) map.set(`agent:${a.id}`, a.person ? `${a.name} (agent for ${a.person})` : `${a.name} (agent)`);
  for (const t of tokens) map.set(`token:${t.id}`, `${t.name} (token)`);
  for (const c of clients) map.set(`client:${c.id}`, `${c.names.slice(0, 2).join(', ')}${c.names.length > 2 ? ` and ${c.names.length - 2} more` : ''} (connector client)`);
  for (const s of sources) map.set(`connector:${s.id}`, `${s.name} (connector)`);
  return {
    of(id) {
      if (FIXED[id]) return FIXED[id];
      const known = map.get(id);
      if (known) return known;
      if (id.startsWith('person:')) return user.get(id.slice(7)) ?? 'A person no longer here';
      if (id.startsWith('agent-of:')) return `An agent for ${user.get(id.slice(9)) ?? 'a person no longer here'}`;
      if (id.startsWith('pool:')) return 'Connector pool';
      if (id.startsWith('module:')) return `Module app ${id.slice(7)}`;
      if (id.startsWith('client:')) return `Connector client ${id.slice(7)}`;
      return id;
    },
  };
}
