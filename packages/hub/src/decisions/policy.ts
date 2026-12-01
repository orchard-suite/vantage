/**
 * Ruling policies (VAN-2016): who rules a record, set on a layer and
 * inherited down the tree. A record reads its registry's workspace, that
 * workspace's owner scope and each scope above it, the layer for the kind
 * of its own scope, then the estate. The nearest layer that sets a field
 * wins, field by field; a locked layer holds for every layer under it.
 * Nothing here checks who may write a policy (policy-write.ts) or who rules
 * (authority.ts): it is the model and its rows.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { lineage } from '../scopes/repo.ts';

/** Who may rule, as a policy names them. */
export const RULER_WORDS = ['steward', 'owner', 'record-owner', 'deciders'] as const;
export type RulerWord = (typeof RULER_WORDS)[number];

const RulerSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((r) => (RULER_WORDS as readonly string[]).includes(r) || /^person:\S+$/.test(r) || /^team:\S+$/.test(r), {
    message: `a ruler is person:<address>, team:<name>, or one of ${RULER_WORDS.join(', ')}`,
  });

const FIELDS = {
  rulers: z.array(RulerSchema).min(1).max(50).optional().describe('Who may rule: person:<address>, team:<name>, steward, owner, record-owner, deciders'),
  needs: z.number().int().min(1).max(20).optional().describe('How many different rulers must accept the same revision'),
  separate: z.boolean().optional().describe('Whether a person who wrote a revision of the proposal counts for nothing in its ruling'),
  agents: z.boolean().optional().describe('Whether an agent acting for a ruler may rule for them, in a session or under a delegation that lists rule'),
  escalate_days: z.number().int().min(1).max(365).optional().describe('After a proposal waits this many days, the rulers of the layer above may rule on it too'),
};

export const PolicyFieldsSchema = z.object(FIELDS).strict();
export type PolicyFields = z.output<typeof PolicyFieldsSchema>;

export const PolicySchema = z
  .object({
    ...FIELDS,
    lines: PolicyFieldsSchema.optional().describe('The same fields for a record that sets or changes a position in a standard'),
    locked: z.boolean().optional().describe('Every layer under this one takes its policy and sets none of its own'),
  })
  .strict();
export type Policy = z.output<typeof PolicySchema>;

export const FIELD_NAMES = ['rulers', 'needs', 'separate', 'agents', 'escalate_days'] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

/** A layer: `estate`, `kind:<scope kind>`, `scope:<id>`, or `workspace:<id>`. */
export type Layer = 'estate' | `kind:${string}` | `scope:${string}` | `workspace:${string}`;

export interface PolicyRow {
  readonly layer: Layer;
  readonly policy: Policy;
  readonly updated_by: string | null;
  readonly updated_at: Date;
}

/** The policy that applies, each field with the layer that set it. Rulers stay null where no layer names any. */
export interface Effective {
  readonly rulers: readonly string[] | null;
  readonly needs: number;
  readonly separate: boolean;
  readonly agents: boolean;
  readonly escalateDays: number | null;
  /** The layer each field came from; a field no layer set is absent. */
  readonly from: Partial<Record<FieldName, Layer>>;
  /** The layer that locks the chain, when one does. */
  readonly lockedBy: Layer | null;
}

export async function policyRows(db: Db, orgId: string): Promise<PolicyRow[]> {
  return db.query<PolicyRow>('select layer, policy, updated_by, updated_at from ruling_policies where org_id = $1 order by layer', [orgId]);
}

export async function layerPolicy(db: Db, orgId: string, layer: Layer): Promise<Policy | undefined> {
  return (await maybe<{ policy: Policy }>(db, 'select policy from ruling_policies where org_id = $1 and layer = $2', [orgId, layer]))?.policy;
}

/** Saves a layer's policy, or takes it away when it sets nothing. */
export async function setLayerPolicy(db: Db, orgId: string, layer: Layer, policy: Policy, by: string): Promise<void> {
  if (!Object.keys(policy).length) {
    await db.query('delete from ruling_policies where org_id = $1 and layer = $2', [orgId, layer]);
    return;
  }
  await db.query(
    `insert into ruling_policies (org_id, layer, policy, updated_by) values ($1, $2, $3, $4)
     on conflict (org_id, layer) do update set policy = excluded.policy, updated_by = excluded.updated_by, updated_at = now()`,
    [orgId, layer, JSON.stringify(policy), by],
  );
}

/** A workspace's layers, nearest first: the workspace, its owner scope and each scope above, the kind of its owner scope, the estate. */
export async function chainOf(db: Db, orgId: string, workspaceId: string): Promise<Layer[]> {
  const scope = (await maybe<{ scope: string | null }>(db, 'select scope from workspaces where id = $1', [workspaceId]))?.scope ?? null;
  const above = scope ? await lineage(db, orgId, scope) : [];
  const kind = above[0]?.kind;
  return [`workspace:${workspaceId}`, ...above.map((s): Layer => `scope:${s.id}`), ...(kind ? [`kind:${kind}` as Layer] : []), 'estate'];
}

/** The chain as far as its lock reaches: a locked layer drops every layer nearer than it. */
export function heldChain(chain: readonly Layer[], policies: ReadonlyMap<string, Policy>): { chain: Layer[]; lockedBy: Layer | null } {
  for (let i = chain.length - 1; i >= 0; i -= 1) if (policies.get(chain[i]!)?.locked) return { chain: chain.slice(i), lockedBy: chain[i]! };
  return { chain: [...chain], lockedBy: null };
}

const DEFAULTS = { needs: 1, separate: false, agents: false } as const;

/** The policy a chain gives, for plain records or for those that set a line. Pure: the caller loads the layers. */
export function resolve(chain: readonly Layer[], policies: ReadonlyMap<string, Policy>, lines = false): Effective {
  const held = heldChain(chain, policies);
  const from: Partial<Record<FieldName, Layer>> = {};
  const pick = <K extends FieldName>(k: K): PolicyFields[K] | undefined => {
    if (lines) {
      for (const layer of held.chain) {
        const v = policies.get(layer)?.lines?.[k];
        if (v !== undefined) {
          from[k] = layer;
          return v;
        }
      }
    }
    for (const layer of held.chain) {
      const v = policies.get(layer)?.[k];
      if (v !== undefined) {
        from[k] = layer;
        return v;
      }
    }
    return undefined;
  };
  return {
    rulers: pick('rulers') ?? null,
    needs: pick('needs') ?? DEFAULTS.needs,
    separate: pick('separate') ?? DEFAULTS.separate,
    agents: pick('agents') ?? DEFAULTS.agents,
    escalateDays: pick('escalate_days') ?? null,
    from,
    lockedBy: held.lockedBy,
  };
}

/** The layers of every workspace's chain, read once for a set of records. */
export class Policies {
  private rows?: Map<string, Policy>;
  private readonly chains = new Map<string, Layer[]>();

  constructor(
    private readonly db: Db,
    private readonly orgId: string,
  ) {}

  async all(): Promise<Map<string, Policy>> {
    return (this.rows ??= new Map((await policyRows(this.db, this.orgId)).map((r) => [r.layer, r.policy])));
  }

  async chain(workspaceId: string): Promise<Layer[]> {
    let c = this.chains.get(workspaceId);
    if (!c) this.chains.set(workspaceId, (c = await chainOf(this.db, this.orgId, workspaceId)));
    return c;
  }

  async effective(workspaceId: string, lines = false): Promise<Effective> {
    return resolve(await this.chain(workspaceId), await this.all(), lines);
  }

  /** The policy of the chain above the layer that named the rulers: where a proposal escalates to. */
  async above(workspaceId: string, from: Layer | undefined, lines = false): Promise<Effective | undefined> {
    const chain = await this.chain(workspaceId);
    const at = from ? chain.indexOf(from) : -1;
    if (at < 0 || at === chain.length - 1) return undefined;
    return resolve(chain.slice(at + 1), await this.all(), lines);
  }
}
