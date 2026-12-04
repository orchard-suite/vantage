/**
 * Who may write a journal (VAN-2018): one check, at the journal store's
 * write, for every way in (the API, MCP, the pages, the import). A
 * personal journal is written by its owner, or by an agent acting as them
 * in a session they started. A background run (a standing delegation's or
 * a routine's) writes it only where the owner turned on background
 * writers, and its version names the run. An automation token, a
 * connector, a module, and a mirror never write one. A team journal is
 * written only by its workspace agent's journal job, which has not
 * shipped, so nobody writes one yet.
 */
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { forbidden } from '../http.ts';
import { ownSpace } from '../areas/area.ts';

/** The workspace facts the check reads. */
export type JournalHome = Pick<AccessibleWorkspace, 'id' | 'org_id' | 'slug' | 'kind' | 'owner_user_id' | 'settings' | 'area_of'>;

/** The personal workspace setting that lets background runs write its journal: off unless its owner turns it on. */
export const BACKGROUND_WRITERS = 'journalBackgroundWriters';

/** Whether a workspace's owner lets background runs write its journal. */
export function backgroundWritersOn(ws: Pick<AccessibleWorkspace, 'settings'>): boolean {
  return ws.settings[BACKGROUND_WRITERS] === 'on';
}

/** What a version records of an allowed writer: the agent it came through, and the background run it belongs to. */
export interface JournalWriter {
  readonly agent: string | null;
}

/** Refuses a writer VAN-2018 keeps out, with why and what would let it in; answers what the version records. A job's run is named by its template (job), never by its install's id. */
export function journalWriter(p: Principal, ws: JournalHome, job?: string): JournalWriter {
  if (!ownSpace(ws)) throw forbidden(`${ws.slug}'s journal is written by the workspace agent's journal job, and nobody writes a team journal until it ships`);
  if (p.connector || p.module || p.mirror) throw forbidden(`${ws.slug}'s journal is written only by its owner and the agents acting for them; an app writes none`);
  if (ws.owner_user_id !== p.userId) throw forbidden(`${ws.slug}'s journal is written only by its owner and the agents acting for them`);
  if (p.token?.kind === 'automation') throw forbidden(`an automation token never writes a journal; ${ws.slug}'s journal is written by its owner and the agents acting for them in a session they started`);
  const agent = p.agent?.label ?? p.client ?? null;
  if (!p.background) return { agent };
  const run = `${p.background.kind} ${p.background.ref}`;
  if (!backgroundWritersOn(ws)) throw forbidden(`a background run (${run}) does not write ${ws.slug}'s journal; its owner lets background runs write it with the setting journal: background writers, on the workspace's Settings tab`);
  return { agent: job ? `the ${job} job` : `${agent ?? 'an agent'} under ${run}` };
}
