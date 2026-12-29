/** What an answer ran on, for telling a new version's answers from the old one's: its agent and copy, the organization's rules, and the trials its person was in. */
import { maybe, type Db } from '../../db/db.ts';
import { estateFor, templatesFor, trialsOf } from './trials.ts';

export interface RanOn {
  /** The agent and its version: `sprout@3`. */
  readonly agent?: string;
  readonly rules?: number;
  readonly trials?: readonly string[];
}

export async function turnRanOn(db: Db, orgId: string, userId: string, conversationId: string): Promise<RanOn & Readonly<Record<string, unknown>>> {
  const template = (await maybe<{ template: string | null }>(db, 'select template from sprout_conversation_rows where id = $1', [conversationId]))?.template;
  const [trials, rules, all] = [await trialsOf(db, orgId, userId), (await estateFor(db, orgId, userId)).version, template ? await templatesFor(db, { orgId, userId }) : []];
  const copy = all.find((t) => t.name === template)?.approved;
  return { ...(template && copy ? { agent: `${template}@${copy.version}` } : {}), ...(rules ? { rules } : {}), ...(trials.length ? { trials: trials.map((t) => t.id) } : {}) };
}
