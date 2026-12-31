/**
 * The resume card (VAN-3080): what a claim answers when the run before it
 * did not finish. How that run ended and when, its agent, where its
 * session stood in git, its last notes, and the item's last handoff, so
 * the next run starts from where the last one stopped.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { agentLabels } from '../auth/agents.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { clockOf } from '../day.ts';
import { UNFINISHED, type EventData, type ItemState, type ReleaseHow } from './state.ts';
import type { GitFacts } from './liveness.ts';
import { EDITED, UNRETRACTED } from './note-sql.ts';

/** The most notes of the run before a card carries. */
const CARD_NOTES = 3;
/** The longest note or handoff a card carries; the item has the rest. */
const CARD_TEXT = 300;

const ENDED: Record<ReleaseHow, string> = { finished: 'finished', released: 'let go', exited: 'exited', lost: 'stopped answering', lapsed: 'let its claim lapse', stopped: 'was stopped', rested: 'ended its turn', restarted: 'was cut off when its machine started again' };

const clip = (t: string): string => {
  const one = t.replace(/\s+/g, ' ').trim();
  return one.length > CARD_TEXT ? `${one.slice(0, CARD_TEXT - 1)}…` : one;
};

/** Where a session stood, in a few words. */
export function factsText(f: GitFacts): string {
  const at = [f.repository, f.branch ? `branch ${f.branch}` : '', f.commit ? `at ${f.commit.slice(0, 9)}` : ''].filter(Boolean).join(' ');
  const dirty = f.uncommitted === undefined ? '' : f.uncommitted ? `${f.uncommitted} file${f.uncommitted === 1 ? '' : 's'} not committed` : 'nothing uncommitted';
  return [at, dirty].filter(Boolean).join(', ');
}

/**
 * The card for a claim by `run` on an item, as lines that follow the
 * claim's line; empty when the last claim on it finished or let go, when
 * none ended, or when it was this run's own.
 */
export async function resumeCard(db: Db, itemId: string, run: string): Promise<string> {
  const end = await maybe<{ position: string; at: Date; how: ReleaseHow | null }>(db, "select position, at, data ->> 'how' as how from item_events where item_id = $1 and type = 'released' and data ? 'how' order by position desc limit 1", [itemId]);
  if (!end?.how || !UNFINISHED.includes(end.how)) return '';
  const claimed = await maybe<{ data: Extract<EventData, { type: 'claimed' }> }>(db, "select data from item_events where item_id = $1 and type = 'claimed' and position < $2 order by position desc limit 1", [itemId, end.position]);
  const was = claimed?.data.run;
  if (!was || was === run) return '';
  const agent = claimed.data.agentId ? (await agentLabels(db, [claimed.data.agentId])).get(claimed.data.agentId) : undefined;
  const lines = [`Resume: the run before, ${agent ?? 'a run'}, ${ENDED[end.how]} at ${clockOf(end.at)} before it finished.`];
  const facts = (await maybe<{ facts: GitFacts | null }>(db, 'select r.facts from runs r join items i on i.org_id = r.org_id where i.id = $1 and r.id = $2', [itemId, was]))?.facts;
  if (facts && factsText(facts)) lines.push(`where it stood: ${factsText(facts)}`);
  const notes = await db.query<{ at: Date; text: string }>(`select e.at, coalesce(${EDITED('e')}, e.data ->> 'text') as text from item_events e where e.item_id = $1 and e.run = $2 and e.type = 'noted' and ${UNRETRACTED('e')} order by e.position desc limit $3`, [itemId, was, CARD_NOTES]);
  for (const n of notes.reverse()) lines.push(`its note ${clockOf(n.at)}: ${clip(n.text)}`);
  if (!notes.length) lines.push('it left no notes');
  const handoff = await maybe<{ text: string }>(db, "select data -> 'run' ->> 'handoff' as text from item_events where item_id = $1 and type = 'ran' and data -> 'run' ? 'handoff' order by position desc limit 1", [itemId]);
  if (handoff?.text) lines.push(`last handoff: ${clip(handoff.text)}`);
  return `\n${lines.map((l, i) => (i ? `  ${l}` : l)).join('\n')}`;
}

/** Who an item is held for after a run ended unfinished, while the hold lasts. */
export async function resumeOf(ctx: AppContext, item: ItemState): Promise<{ resume: { agent: string; shown: AgentShown; until: string } } | Record<string, never>> {
  const r = item.resume;
  if (!r || Date.parse(r.until) <= Date.now() || item.claim) return {};
  const ref = { agent: r.agentId, run: r.run };
  const shown = (await agentsShown(ctx.dbRead, item.orgId, [ref]))(ref);
  return { resume: { agent: shown.label, shown, until: r.until } };
}
