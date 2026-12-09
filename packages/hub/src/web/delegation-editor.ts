/**
 * The delegation editor (VAN-5017, VAN-2010), as the app draws it: one
 * control per act, Alone,
 * Ask first, or Never, with presets, and a lock where the ruling policy
 * keeps an act from agents. It writes the same model the hub always kept:
 * the acts alone are the delegation's policy, the acts never its never
 * list, and every other act it asks first. A new one picks what it covers,
 * a scope and those under it or a kind; a change keeps what it covers.
 * Beside it, the terms in plain words, and what changed from now.
 */
import type { AgentCard, AgentDelegation } from '../floor/agents.ts';
import { actStands, POLICY_ACTS, QUIET_DAYS, type ActStand, type PolicyAct } from '../tracking/standing.ts';
import { whenText } from '../day.ts';
import { agentName } from '../floor/words.ts';
import { actWords } from './agents-page.ts';

/** The presets a person starts from: everything asked first, keeping a board, or running the work. */
export const PRESETS: Readonly<Record<'ask' | 'board' | 'work', { readonly label: string; readonly alone: readonly PolicyAct[] }>> = {
  ask: { label: 'Asks first for everything', alone: [] },
  board: { label: 'Keeps the board', alone: ['file', 'link', 'order', 'dates', 'horizon', 'triage', 'status', 'ask'] },
  work: { label: 'Runs the work', alone: ['file', 'split', 'link', 'order', 'dates', 'horizon', 'triage', 'risk', 'status', 'ask'] },
};

/** A place a new delegation may cover. */
export interface Reach {
  readonly value: string;
  readonly name: string;
  readonly note: string;
  readonly depth: number;
  /** The ruling policy there does not let agents rule, so `rule` is held at Ask first. */
  readonly ruleLocked: boolean;
}

export interface EditorInput {
  readonly agent: AgentCard;
  /** The delegation being changed; absent for a new one. */
  readonly existing?: AgentDelegation;
  /** Scopes and kinds a new one may cover. */
  readonly scopes: readonly Reach[];
  readonly kinds: readonly Reach[];
  /** For a change: the ruling policy where it reaches keeps agents from ruling, and the layer that says so. */
  readonly ruleLock?: string | null;
  readonly today: string;
}

export const LOCK_WORDS = 'Rules here keep decisions for people';

export interface DelegationView {
  readonly agent: { readonly id: string; readonly name: string; readonly person: string; readonly host: string | null };
  readonly title: string;
  readonly sub: string;
  /** The delegation being changed, by number; null for a new one. */
  readonly number: number | null;
  /** What a change covers, fixed; a new one picks from `scopes` and `kinds`. */
  readonly fixed: { readonly where: string; readonly over: AgentDelegation['over'] } | null;
  readonly scopes: readonly Reach[];
  readonly kinds: readonly Reach[];
  readonly acts: readonly { readonly act: PolicyAct; readonly words: string }[];
  /** How each act stands to start, and for a change how it stands now. */
  readonly stands: Readonly<Record<PolicyAct, ActStand>>;
  readonly was: Readonly<Record<PolicyAct, ActStand>> | null;
  readonly presets: readonly { readonly id: string; readonly label: string; readonly alone: readonly PolicyAct[] }[];
  /** For a change: why ruling is held at Ask first, when the ruling policy says so. */
  readonly ruleLock: string | null;
  readonly lockWords: string;
  readonly ends: string;
  readonly today: string;
  readonly quiet: number;
}

export function delegationView(v: EditorInput): DelegationView {
  const name = agentName(v.agent);
  const d = v.existing;
  const stands = d ? actStands(d) : actStands({ policy: PRESETS.board.alone, never: [] });
  const ruleLock = d && v.ruleLock ? `${LOCK_WORDS} (${v.ruleLock})` : null;
  if (ruleLock && stands.rule === 'alone') stands.rule = 'ask';
  return {
    agent: { id: v.agent.id, name, person: v.agent.person.name, host: v.agent.host },
    title: d ? 'Working alone' : 'Let an agent work alone',
    sub: d ? `Granted ${whenText(d.grantedAt).split(', ')[0]!} by ${d.grantedBy}` : `For ${name}, acting for ${v.agent.person.name}`,
    number: d?.number ?? null,
    fixed: d ? { where: d.over.kind === 'scope' ? d.over.name : `the kind ${d.over.address}`, over: d.over } : null,
    scopes: v.scopes,
    kinds: v.kinds,
    acts: POLICY_ACTS.map((act) => ({ act, words: actWords(act) })),
    stands,
    was: d ? actStands(d) : null,
    presets: (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((id) => ({ id, label: PRESETS[id].label, alone: PRESETS[id].alone })),
    ruleLock,
    lockWords: LOCK_WORDS,
    ends: d?.ends ?? new Date(Date.parse(`${v.today}T12:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10),
    today: v.today,
    quiet: d?.quietDays ?? QUIET_DAYS,
  };
}
