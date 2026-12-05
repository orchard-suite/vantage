/**
 * Claude Code's transcript of each Sprout session, kept in the database so
 * any copy of the hub resumes a conversation another copy ran (ORC-0063,
 * left open: tried and kept). Claude Code writes its local copy first and
 * mirrors each batch here; a resume loads the whole session back. An entry
 * with a uuid is kept once however often it is sent.
 */
import type { SessionKey, SessionStore, SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk';
import type { Db } from '../db/db.ts';

export function transcriptStore(db: Db): SessionStore {
  return {
    async append(key: SessionKey, entries: SessionStoreEntry[]): Promise<void> {
      if (entries.length === 0) return;
      await db.query(
        `insert into sprout_transcripts (session_id, subpath, project_key, uuid, entry)
           select $1, $2, $3, e->>'uuid', e from unnest($4::jsonb[]) with ordinality as t(e, o) order by o
           on conflict (session_id, subpath, uuid) where uuid is not null do nothing`,
        [key.sessionId, key.subpath ?? '', key.projectKey, entries.map((e) => JSON.stringify(e))],
      );
    },
    async load(key: SessionKey): Promise<SessionStoreEntry[] | null> {
      const rows = await db.query<{ entry: SessionStoreEntry }>('select entry from sprout_transcripts where session_id = $1 and subpath = $2 order by n', [key.sessionId, key.subpath ?? '']);
      return rows.length ? rows.map((r) => r.entry) : null;
    },
    async listSubkeys(key: { projectKey: string; sessionId: string }): Promise<string[]> {
      const rows = await db.query<{ subpath: string }>("select distinct subpath from sprout_transcripts where session_id = $1 and subpath <> ''", [key.sessionId]);
      return rows.map((r) => r.subpath);
    },
    async delete(key: SessionKey): Promise<void> {
      await db.query('delete from sprout_transcripts where session_id = $1', [key.sessionId]);
    },
  };
}
