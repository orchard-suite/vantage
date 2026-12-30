/**
 * Status editions (VAN-3031), numbered per scope like a standard's
 * editions: at most one draft waits, one past the last published, and a
 * published edition never changes. The text of one is a header, the
 * facts the hub filled, and the words around them, which cite each fact
 * by its id: `[shipped:SW-12]`.
 */
import { parse, stringify } from 'yaml';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { clockOf, dayOf } from '../day.ts';
import { FACT_KINDS, type Fact } from './facts.ts';

/** Where text and links name status editions: `status/<scope>`, `status/<scope>@<n>`. */
export const STATUS = 'status';

export interface StatusEdition {
  readonly scope: string;
  readonly number: number;
  readonly state: 'draft' | 'published';
  /** When the facts start: the last edition's fill; null for a first edition, which looks back 30 days. */
  readonly since: string | null;
  /** When the hub filled the facts. */
  readonly until: string;
  readonly facts: readonly Fact[];
  readonly words: string;
  /** The person it is for: who publishes it. */
  readonly ownerId: string | null;
  readonly writtenBy: string | null;
  readonly writtenAgent: string | null;
  readonly publishedBy: string | null;
  readonly publishedAt: string | null;
}

interface Row {
  readonly scope: string;
  readonly number: number;
  readonly state: StatusEdition['state'];
  readonly since: Date | null;
  readonly until: Date;
  readonly facts: Fact[];
  readonly words: string;
  readonly owner_id: string | null;
  readonly written_by: string | null;
  readonly written_agent: string | null;
  readonly published_by: string | null;
  readonly published_at: Date | null;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);
const fromRow = (r: Row): StatusEdition => ({ scope: r.scope, number: Number(r.number), state: r.state, since: iso(r.since), until: iso(r.until)!, facts: r.facts, words: r.words, ownerId: r.owner_id, writtenBy: r.written_by, writtenAgent: r.written_agent, publishedBy: r.published_by, publishedAt: iso(r.published_at) });

/** A scope's editions, newest first. */
export async function editionsOf(db: Db, orgId: string, scope: string, limit = 50): Promise<StatusEdition[]> {
  return (await db.query<Row>(`select * from status_editions where org_id = $1 and scope = $2 order by number desc limit ${Math.min(Math.max(1, limit), 200)}`, [orgId, scope])).map(fromRow);
}

export async function editionAt(db: Db, orgId: string, scope: string, n: number): Promise<StatusEdition | undefined> {
  const r = await maybe<Row>(db, 'select * from status_editions where org_id = $1 and scope = $2 and number = $3', [orgId, scope, n]);
  return r ? fromRow(r) : undefined;
}

/** The draft that waits, and the last published edition. */
export async function currentOf(db: Db, orgId: string, scope: string): Promise<{ draft?: StatusEdition; published?: StatusEdition }> {
  const rows = (await db.query<Row>("select * from status_editions where org_id = $1 and scope = $2 and (state = 'draft' or number = (select max(number) from status_editions where org_id = $1 and scope = $2 and state = 'published'))", [orgId, scope])).map(fromRow);
  const draft = rows.find((r) => r.state === 'draft');
  const published = rows.find((r) => r.state === 'published');
  return { ...(draft ? { draft } : {}), ...(published ? { published } : {}) };
}

/** Writes an edition whole: a new draft, a draft's new words and facts, or its publishing. */
export async function saveEdition(tx: Db, orgId: string, e: StatusEdition): Promise<void> {
  await tx.query(
    `insert into status_editions (org_id, scope, number, state, since, until, facts, words, owner_id, written_by, written_agent, published_by, published_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     on conflict (org_id, scope, number) do update set state = excluded.state, until = excluded.until, facts = excluded.facts, words = excluded.words, written_by = excluded.written_by, written_agent = excluded.written_agent, published_by = excluded.published_by, published_at = excluded.published_at, updated_at = now()`,
    [orgId, e.scope, e.number, e.state, e.since, e.until, JSON.stringify(e.facts), e.words, e.ownerId, e.writtenBy, e.writtenAgent, e.publishedBy, e.publishedAt],
  );
}

export async function watchersOf(db: Db, orgId: string, scope: string): Promise<string[]> {
  return (await db.query<{ user_id: string }>('select user_id from status_watchers where org_id = $1 and scope = $2 order by user_id', [orgId, scope])).map((r) => r.user_id);
}

export async function setWatchers(tx: Db, orgId: string, scope: string, userIds: readonly string[]): Promise<void> {
  await tx.query('delete from status_watchers where org_id = $1 and scope = $2', [orgId, scope]);
  for (const u of new Set(userIds)) await tx.query('insert into status_watchers (org_id, scope, user_id) values ($1, $2, $3)', [orgId, scope, u]);
}

/** `payments` or `payments@3`: the scope, and the edition when one is named. */
export function statusAt(text: string): { scope: string; number?: number } {
  const m = /^(.+)@(\d+)$/.exec(text);
  return m ? { scope: m[1]!, number: Number(m[2]) } : { scope: text };
}

/** A fact as its line in the text. */
export const factLine = (f: Fact): string => `- [${f.id}] ${f.line} (\`${f.address}\`)`;

/** The ids the words cite. */
export function citations(words: string): string[] {
  return [...new Set([...words.matchAll(new RegExp(`\\[((?:${FACT_KINDS.join('|')}):[^\\]\\s]+)\\]`, 'g'))].map((m) => m[1]!))];
}

export interface Head {
  readonly owner: string;
  readonly steward: string | null;
  readonly watchers: readonly string[];
  readonly writer: string | null;
}

const FACTS_NOTE = 'The hub filled these from proof since the last edition. The words cite them by id, like [shipped:SW-12]; a write sends only ## Words, or sends these back as they are: one that changes, adds, or drops one is refused.';

/** An edition as text: its header, its facts, and its words. A draft not yet saved reads the same, with `state: new`; `hidden` is how many facts its reader is not shown. */
export function editionText(e: StatusEdition, h: Head, saved: boolean, hidden = 0): string {
  const header = {
    status: e.scope,
    edition: e.number,
    state: saved ? e.state : 'new',
    since: e.since ? `${dayOf(e.since)} (edition ${e.number - 1})` : `${dayOf(new Date(Date.parse(e.until) - 30 * 86_400_000))} (the first edition looks back 30 days)`,
    until: clockOf(e.until),
    owner: h.owner,
    ...(h.steward ? { steward: h.steward } : {}),
    watchers: [...h.watchers],
    ...(h.writer ? { written_by: h.writer } : {}),
    ...(e.publishedAt ? { published: clockOf(e.publishedAt) } : {}),
  };
  const more = hidden ? `${hidden} more ${hidden === 1 ? 'is' : 'are'} about restricted work that you may not open.` : '';
  const facts = [e.facts.length ? e.facts.map(factLine).join('\n') : hidden ? '' : '- none: nothing shipped, started, slipped, or waits in this scope since the last edition', more].filter(Boolean).join('\n\n');
  return `---\n${stringify(header, { lineWidth: 0 })}---\n\n## Facts\n\n${FACTS_NOTE}\n\n${facts}\n\n## Words\n\n${e.words.trim() ? `${e.words.trim()}\n` : ''}`;
}

export interface ParsedEdition {
  readonly head: Record<string, unknown>;
  /** The fact lines as the text gave them, or undefined when it has no Facts section. */
  readonly facts: string[] | undefined;
  readonly words: string;
}

/** Reads an edition's text back: its header, its fact lines, and its words. */
export function parseEdition(text: string): ParsedEdition {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  let head: Record<string, unknown> = {};
  let rest = text.replace(/\r\n/g, '\n');
  if (m) {
    try {
      head = (parse(m[1]!) ?? {}) as Record<string, unknown>;
    } catch (err) {
      throw badRequest(`the edition's header does not parse: ${(err as Error).message}`);
    }
    rest = m[2]!;
  }
  const w = /(^|\n)## Words\n/.exec(rest);
  if (!w) throw badRequest('a status edition ends with a ## Words section: the words around the facts, citing them by id');
  const before = rest.slice(0, w.index);
  const words = rest.slice(w.index + w[0].length).replace(/^\n+/, '').replace(/\s+$/, '');
  const f = /(^|\n)## Facts\n/.exec(before);
  const facts = f ? before.slice(f.index + f[0].length).split('\n').filter((l) => l.startsWith('- ')) : undefined;
  return { head, facts, words };
}
