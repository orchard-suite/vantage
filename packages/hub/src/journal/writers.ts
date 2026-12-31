/**
 * Who may write a journal (VAN-2018): one check, at the journal store's
 * write, for every way in (the API, MCP, the pages, the import). A
 * personal journal is written by its owner, or by an agent acting as them
 * in a session they started. A background run (a standing delegation's or
 * a routine's) writes it only where the owner turned on background
 * writers, and its version names the run. An automation token, a
 * connector, a module, and a mirror never write one. A team journal is
 * written by its workspace agent's journal job, which has not shipped, and
 * by whom its owner lets in (VAN-2030): its authors and their agents in a
 * session they started, and an automation token made for it alone.
 */
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { forbidden } from '../http.ts';
import { ownSpace } from '../areas/area.ts';

/** The workspace facts the check reads. */
export type JournalHome = Pick<AccessibleWorkspace, 'id' | 'org_id' | 'slug' | 'kind' | 'owner_user_id' | 'settings' | 'area_of' | 'role' | 'level'>;

/** The personal workspace setting that lets background runs write its journal: off unless its owner turns it on. */
export const BACKGROUND_WRITERS = 'journalBackgroundWriters';

/** The team workspace setting that lets its authors, and agents acting for them in a session, write its journal (VAN-2030). */
export const MEMBER_WRITERS = 'journalMemberWriters';

/** The team workspace setting that lets an automation token made for it alone write its journal (VAN-2030). */
export const TOKEN_WRITERS = 'journalTokenWriters';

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
  if (!ownSpace(ws)) return teamWriter(p, ws);
  if (p.connector || p.module || p.mirror) throw forbidden(`${ws.slug}'s journal is written only by its owner and the agents acting for them; an app writes none`);
  if (ws.owner_user_id !== p.userId) throw forbidden(`${ws.slug}'s journal is written only by its owner and the agents acting for them`);
  if (p.token?.kind === 'automation') throw forbidden(`an automation token never writes a journal; ${ws.slug}'s journal is written by its owner and the agents acting for them in a session they started`);
  const agent = p.agent?.label ?? p.client ?? null;
  if (!p.background) return { agent };
  const run = runName(p.background);
  if (!backgroundWritersOn(ws)) throw forbidden(`a background run (${run}) does not write ${ws.slug}'s journal; its owner lets background runs write it with the setting journal: background writers, on the space's Settings tab`);
  return { agent: job ? `the ${job} job` : `${agent ?? 'an agent'} under ${run}` };
}

/** A background run in the glossary's words (guide#vantages-words): a routine is a delegation job. */
const runName = (b: NonNullable<Principal['background']>): string => `${b.kind === 'routine' ? 'delegation job' : b.kind} ${b.ref}`;

/** A team journal's writer (VAN-2030): an author or their agent where member writers is on, a token made for it alone where token writers is on. */
function teamWriter(p: Principal, ws: JournalHome): JournalWriter {
  const members = ws.settings[MEMBER_WRITERS] === 'on';
  const tokens = ws.settings[TOKEN_WRITERS] === 'on';
  const switches = 'its owner lets members write it with journal: member writers, or a token made for it alone with journal: token writers, on the space\'s Settings tab';
  if (!members && !tokens) throw forbidden(`${ws.slug}'s journal is written by the space agent's journal job, which has not shipped; ${switches}`);
  if (p.connector || p.module || p.mirror) throw forbidden(`${ws.slug}'s journal is written only by its members and the tokens its owner lets in; an app writes none`);
  if (p.token?.kind === 'automation') {
    if (!tokens) throw forbidden(`an automation token does not write ${ws.slug}'s journal; ${switches}`);
    if (p.token.scope.workspaceId !== ws.id || p.token.scope.role !== 'author') throw forbidden(`only an automation token made for ${ws.slug} alone, at author, writes its journal`);
    return { agent: p.agent?.label ?? `the automation token ${p.token.id}` };
  }
  if (p.background) throw forbidden(`a background run (${runName(p.background)}) does not write ${ws.slug}'s journal`);
  if (!members) throw forbidden(`${ws.slug}'s journal is written only by a token made for it alone; ${switches}`);
  if (ws.role !== 'author') throw forbidden(`${ws.slug}'s journal is written by its authors; you may read it`);
  return { agent: p.agent?.label ?? p.client ?? null };
}
