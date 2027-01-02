/**
 * What shipped, as a chief of staff's chat shows it and its agent hears it
 * (VAN-5041 point 15). An item that shipped is a line in the chat and no
 * turn: the line says whether its change is live yet, worked out from the
 * item each time it is read, so it turns true on its own. The agent is told
 * of each line its person saw since the last message it was handed, with
 * the next one.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { linksFor } from '../text/links.ts';
import type { ItemState } from '../tracking/state.ts';
import { parseCommitTarget } from '../tracking/commit-target.ts';
import { statesByIds } from '../tracking/store.ts';
import type { NewsLine } from '../tracking/wake-words.ts';
import { evidenceRows } from '../web/work-evidence.ts';
import type { ShippedFacts } from './asked-shape.ts';
import { COMPACT } from './contract.ts';

/** Whether a done item's change is live, in a few words: once a release or a deploy carried every commit of it. A commit to a repository that releases nothing (`releasing` leaves it out) is never waited for; nothing is said of an item no commit is known of, as a task done by hand. */
export function liveWords(s: Pick<ItemState, 'class' | 'links'>, releasing: ReadonlySet<string>): string | undefined {
  if (s.class !== 'done') return undefined;
  const out = evidenceRows(s.links).filter((r) => r.kind === 'release' || r.kind === 'deployed');
  const carried = new Set(out.map((r) => `${r.repository}@${r.sha}`));
  if (commitsOf(s).some((c) => releasing.has(c.repository) && !carried.has(`${c.repository}@${c.sha}`))) return 'Not live yet';
  const at = out[0];
  if (!at) return undefined;
  return at.kind === 'release' ? `Live in version ${at.name.replace(/^.*?v?(?=\d)/, '')}` : `Live in ${at.name}`;
}

const commitsOf = (s: Pick<ItemState, 'links'>) => s.links.flatMap((l) => (l.rel === 'proof' ? (parseCommitTarget(l.target) ?? []) : []));

/** Each item by its key, with whether it is live now. */
async function liveByKeys(db: Db, orgId: string, keys: readonly string[]): Promise<{ readonly key: string; readonly live?: string }[]> {
  const ids = keys.length ? await db.query<{ id: string }>('select id from item_rows where org_id = $1 and key = any($2::text[]) and discarded is null', [orgId, [...keys]]) : [];
  if (!ids.length) return [];
  const states = await statesByIds(db, ids.map((r) => r.id));
  // A repository that carried one of these items is known to release; only another one is asked about, since that reads every proof.
  const known = new Set(states.flatMap((s) => evidenceRows(s.links).flatMap((r) => (r.kind === 'release' || r.kind === 'deployed' ? [r.repository] : []))));
  const unknown = [...new Set(states.flatMap((s) => commitsOf(s).map((c) => c.repository)))].filter((r) => !known.has(r));
  if (unknown.length) {
    const releasing = await db.query<{ repository: string }>(
      `select r as repository from unnest($2::text[]) r where exists (
         select 1 from item_links l join item_rows i on i.id = l.item_id
          where i.org_id = $1 and l.rel = 'proof' and l.target like any(array['release:' || r || '@%', 'deployed:' || r || '@%']))`,
      [orgId, unknown],
    );
    for (const r of releasing) known.add(r.repository);
  }
  return states.map((s) => {
    const live = liveWords(s, known);
    return { key: s.key, ...(live ? { live } : {}) };
  });
}

const SHIPPED = "jsonb_path_query(e.body, '$.news[*] ? (@.what == \"shipped\")')";

/** Each item the chat says shipped, by its key: its page, and whether it is live now. One its person may not open is left out. */
export async function shippedIn(ctx: AppContext, p: Principal, conversationId: string): Promise<Readonly<Record<string, ShippedFacts>>> {
  const rows = await ctx.db.query<{ key: string }>(`select distinct l ->> 'key' as key from (select ${SHIPPED} as l from sprout_events e where e.conversation_id = $1 and e.body ->> 'kind' in ('sent', 'news') and e.body ? 'news') x`, [conversationId]);
  if (!rows.length) return {};
  const links = await linksFor(ctx, p, rows.map((r) => r.key));
  const items = await liveByKeys(ctx.db, p.orgId, rows.flatMap((r) => (links.get(r.key)?.kind === 'item' ? [r.key] : [])));
  return Object.fromEntries(items.map(({ key, live }) => [key, { url: links.get(key)!.url, ...(live ? { live } : {}) }]));
}

/** What shipped since the last message its agent was handed before this one, for the agent alone; nothing when nothing did. Read from the chat itself, so a message handed again says the same. */
export async function shippedTold(tx: Db, at: { readonly id: string; readonly org_id: string }, message: string): Promise<string | undefined> {
  const rows = await tx.query<{ line: NewsLine }>(
    `with sent as (
       select e.seq, e.body ->> 'id' as id from sprout_events e
        where e.conversation_id = $1 and e.body ->> 'kind' = 'sent' and not (e.body ? 'hub' and e.body ->> 'text' = $3)),
     this as (select coalesce((select max(seq) from sent where id = $2), 9223372036854775807) as seq)
     select ${SHIPPED} as line from sprout_events e, this
      where e.conversation_id = $1 and e.body ->> 'kind' = 'news' and e.seq < this.seq
        and e.seq > coalesce((select max(s.seq) from sent s where s.seq < this.seq), 0)
      order by e.seq`,
    [at.id, message, COMPACT],
  );
  if (!rows.length) return undefined;
  const states = new Map((await liveByKeys(tx, at.org_id, rows.map((r) => r.line.key))).map((i) => [i.key, i.live]));
  const lines = new Map(
    rows.map(({ line: l }) => {
      const live = states.get(l.key);
      return [l.key, `- ${l.key} "${l.title}"${l.says ? `, ${l.says[0]!.toLowerCase()}${l.says.slice(1)}` : ''}${live ? `: ${live[0]!.toLowerCase()}${live.slice(1)}` : ''}.`] as const;
    }),
  );
  return `[From the hub, not the person: shipped since your last message. Your person already saw a line for each in this chat, so never say again that it shipped. Act on what is yours, and say only what the line lacks and they must know, such as a risk.\n${[...lines.values()].join('\n')}]`;
}
