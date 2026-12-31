/**
 * A rule its person keeps on a sprint's review (VAN-3211): what they always
 * want, in their own words, as one line of the standard that binds the
 * program (VAN-3018). It is an accepted record they wrote with their own
 * hand, so every builder is held to it from now on; where they may not rule
 * on that standard, it waits for whoever does.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { dayOf } from '../day.ts';
import { recordUrl } from '../decisions/read.ts';
import { registriesIn, type RegistryRow } from '../decisions/repo.ts';
import type { DecisionCreate } from '../decisions/types.ts';
import { createDecision } from '../decisions/write.ts';
import { badRequest, HttpError } from '../http.ts';
import { boundBy } from '../standards/inherit.ts';
import { scopeName } from '../standards/model.ts';
import { standardSetting } from '../standards/setting.ts';
import type { ItemState } from '../tracking/state.ts';
import type { ReviewRules, RuleKept } from './contract.ts';
import { sentences } from './pieces.ts';

/** The most a standard's line says. */
export const RULE_MAX = 200;
/** Development, in the scheme a registry starts with: how its things are made. */
const DEVELOPMENT = 5;
/** Who a kept rule binds, of the words the estate uses. */
const BOUND = ['people', 'agents'];

export interface RuleHome extends ReviewRules {
  readonly registry: RegistryRow;
}

/** Where a rule kept on a plan's review is written: the standard of the plan's own space, else of the space most of its shipped work is in, where the reader may write a record. */
export async function ruleHome(ctx: AppContext, p: Principal, plan: Pick<ItemState, 'id' | 'orgId' | 'workspaceId'>): Promise<RuleHome | undefined> {
  const open = new Map((await accessibleWorkspaces(ctx.dbRead, p)).filter((w) => w.role === 'author').map((w) => [w.id, w]));
  const work = await ctx.dbRead.query<{ id: string }>("select workspace_id as id from items where org_id = $1 and plan_id = $2 and class = 'done' group by workspace_id order by count(*) desc, workspace_id", [plan.orgId, plan.id]);
  for (const id of new Set([plan.workspaceId, ...work.map((w) => w.id)])) {
    if (!open.has(id)) continue;
    const [{ key, name }, [registry]] = await Promise.all([boundBy(ctx.dbRead, plan.orgId, id), registriesIn(ctx.dbRead, plan.orgId, [id])]);
    if (key && registry) return { registry, of: name, url: `/standards/${encodeURIComponent(scopeName(key))}` };
  }
  return undefined;
}

/** Writes one rule into its standard, in its person's words. */
export async function keepRule(ctx: AppContext, p: Principal, plan: Pick<ItemState, 'key' | 'title'>, home: RuleHome, words: string): Promise<RuleKept & { readonly id: string }> {
  const said = words.trim();
  if (!said) throw badRequest('a rule says something: what should always hold');
  const line = sentences(said.replace(/\s+/g, ' '), RULE_MAX);
  const s = await standardSetting(ctx.db, p.orgId);
  const binds = BOUND.filter((b) => s.binds.includes(b));
  const record: DecisionCreate = {
    title: line.replace(/\.$/, ''),
    category: (home.registry.categories.find((c) => c.digit === DEVELOPMENT) ?? home.registry.categories[0]!).digit,
    decidedOn: dayOf(),
    context: `Kept as a rule in the review of ${plan.title} (${plan.key}).`,
    decision: said,
    consequences: `Everyone who builds ${home.of} reads this line before they start, and each finished screen of a sprint is held against it.`,
    position: { line, binding: s.bindings[0]!, binds: binds.length ? binds : [...s.binds] },
    changes: 'none',
  };
  let waits = false;
  const made = await createDecision(ctx, p, home.registry.prefix, record).catch((err: unknown) => {
    if (!(err instanceof HttpError) || err.status !== 403) throw err;
    waits = true;
    return createDecision(ctx, p, home.registry.prefix, {
      ...record,
      status: 'proposed',
      ask: {
        question: `Should every builder of ${home.of} be held to this rule? ${line}`,
        choices: [
          { label: 'Keep the rule', line: 'It joins the standard, and every builder is held to it from now on.', decides: true, pick: true, because: `It was asked for in the review of ${plan.title}.` },
          { label: 'Turn it down', line: 'The standard stays as it is.' },
        ],
      },
    });
  });
  return { id: made.id, ref: made.ref, url: recordUrl(made.workspace, made.ref), line, ...(waits ? { waits: true as const } : {}) };
}
