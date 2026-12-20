/**
 * Which settings of an install follow the rule that made it (VAN-3210): a
 * change to the rule reaches each install that still holds the rule's old
 * value, and an install its space changed reads as differing from its
 * rule, setting by setting. Pure, so the views and the rule's change read
 * the same answer.
 */
import type { Install } from './install.ts';
import type { SettingsInput } from './install-write.ts';

/** The settings a rule's installs follow. */
export const FOLLOWED = ['acts', 'budget', 'guidance', 'outside'] as const;
export type Followed = (typeof FOLLOWED)[number];

/** What an install holds when its rule names none of a setting. */
const DEFAULTS: { readonly [F in Followed]: Install[F] } = { acts: 'suggest', budget: null, guidance: '', outside: 'strict' };

/** The value a rule gives a setting. */
export const ruleValue = <F extends Followed>(s: SettingsInput, f: F): Install[F] => (s[f] ?? DEFAULTS[f]) as Install[F];

export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether an install reads a setting: only triage reads `outside`. */
export const reads = (i: Pick<Install, 'trigger'>, f: Followed): boolean => f !== 'outside' || i.trigger.on === 'triage';

/** The settings an install a rule made holds apart from its rule, as its space chose them. */
export function differsFromRule(i: Install, settings: SettingsInput): Followed[] {
  return FOLLOWED.filter((f) => reads(i, f) && !same(i[f], ruleValue(settings, f)));
}
