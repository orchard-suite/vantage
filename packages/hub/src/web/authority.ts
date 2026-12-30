/**
 * Who rules records, as pages show it (VAN-2016, VAN-2017): the policy that
 * applies with the layer each field comes from, a form that sets one
 * layer's own policy and previews who gains and loses the right to rule
 * before it saves, and a workspace's Authority in its settings.
 * The form posts to /api/v1/policies/form, the same service the text verbs call.
 */
import type { Effective } from '../decisions/policy.ts';
import type { FieldName, Policy } from '../decisions/policy-schema.ts';
import type { AuthorityView } from '../governance/workspace-authority.ts';

const FIELD_WORDS: Readonly<Record<FieldName | 'work', string>> = {
  rulers: 'Who rules',
  needs: 'How many must accept',
  separate: 'Writer kept out',
  agents: 'Agents may rule',
  escalate_days: 'Escalates after',
  work: 'Work that needs an item',
};

/** One field of the policy that applies, in words. */
function valueWords(e: Effective, f: FieldName | 'work'): string {
  switch (f) {
    case 'rulers':
      return e.rulers ? e.rulers.join(', ') : 'The default: the record’s owner, else its decision makers, else the space owner';
    case 'needs':
      return String(e.needs);
    case 'separate':
      return e.separate ? 'Yes: whoever wrote a proposal does not rule on it' : 'No';
    case 'agents':
      return e.agents ? 'Yes: an agent acting for a ruler accepts, supersedes, and retires' : 'No: only people take the rule act';
    case 'escalate_days':
      return e.escalateDays ? `${e.escalateDays} days, then the layer above rules too` : 'Never';
    case 'work':
      return e.work === 'all' ? 'Every change' : 'Every new feature. A quick fix only names the feature it fixes';
  }
}

/** One field of the policy that applies: what it is, its value in words, and the layer it comes from. */
export interface PolicyLine {
  readonly label: string;
  readonly value: string;
  readonly from: string;
}

/** The policy that applies, each field with where it comes from. */
export function effectiveLines(e: Effective, names: Readonly<Record<string, string>>): PolicyLine[] {
  const fields: (FieldName | 'work')[] = ['rulers', 'needs', 'separate', 'agents', 'escalate_days', 'work'];
  return fields.map((f) => {
    const l = e.from[f];
    return { label: FIELD_WORDS[f], value: valueWords(e, f), from: l ? `set by ${names[l] ?? l}` : 'the default' };
  });
}

/** A team workspace's Authority: who rules its records now, the policy that applies, the form for its own layer, and who reads it. */
export interface AuthorityModel {
  /** How the policy form names the workspace's own layer. */
  readonly layer: string;
  readonly canEdit: boolean;
  /** Why it cannot be changed here: the layer above that locks it. */
  readonly locked?: string;
  readonly rulers: readonly string[];
  /** Who rules a record that sets a line, when they differ from who rules any record. */
  readonly lineRulers?: readonly string[];
  readonly fields: readonly PolicyLine[];
  readonly own: Policy | null;
  readonly audience: AuthorityView['audience'];
}

export function authorityModel(v: AuthorityView): AuthorityModel {
  return {
    layer: `workspace:${v.slug}`,
    canEdit: v.canEdit,
    ...(v.lockedBy ? { locked: `${v.layerNames[v.lockedBy] ?? v.lockedBy} locks its policy, so this space takes it as it is. Ask its steward or an admin to change it.` } : {}),
    rulers: v.rulers,
    ...(v.lineRulers.join() !== v.rulers.join() ? { lineRulers: v.lineRulers } : {}),
    fields: effectiveLines(v.records, v.layerNames),
    own: v.own,
    audience: v.audience,
  };
}
