/**
 * What runs and claims did (VAN-3123): one row for each `ran` and `claimed`
 * event, with who wrote it, the run, the agent a claim was for, and what a
 * run cost. Spend, claims, and budgets sum these rows and never read event
 * data across items (VAN-3122).
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

const COST = (e: string): string => `${e}.data -> 'run' -> 'cost'`;

/** The columns of an act, read from an event `e`. */
const ACT = (e: string): string => `${e}.position, ${e}.org_id, ${e}.at, ${e}.item_id, ${e}.kind_id, ${e}.type, ${e}.run, ${e}.agent_id, ${e}.actor_id,
  case when ${e}.type = 'claimed' then ${e}.data ->> 'agentId' end as claim_agent,
  coalesce((${e}.data ->> 'back')::boolean, false) as back,
  coalesce(${e}.type = 'ran' and ${e}.data -> 'run' ? 'cost', false) as priced,
  (${COST(e)} ->> 'amount')::numeric as amount, ${COST(e)} ->> 'currency' as currency, (${COST(e)} ->> 'tokens')::numeric as tokens`;

const COLUMNS = 'position, org_id, at, item_id, kind_id, type, run, agent_id, actor_id, claim_agent, back, priced, amount, currency, tokens';
const ACTS = "e.type in ('ran', 'claimed')";
const KEEP = `insert into agent_acts (${COLUMNS}) select ${ACT('e')} from item_events e where ${ACTS}`;

export const agentActs: Model = {
  name: 'agent-acts',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${KEEP} and e.position > $1 and e.position <= $2 on conflict do nothing`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from agent_acts');
    await tx.query(`${KEEP} and e.position <= $1`, [at]);
  },
};

/**
 * An organization's acts as a table: the kept rows and the acts after them
 * that no worker kept yet, so a read is exact at once. `org` is SQL: a
 * parameter or an expression.
 */
export function acts(org: string): string {
  return `(select ${COLUMNS} from agent_acts where org_id = ${org} and ${keptSql(agentActs)}
    union all select ${ACT('e')} from item_events e where e.org_id = ${org} and e.position > ${reachSql(agentActs)} and ${ACTS})`;
}
