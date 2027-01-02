/**
 * The labels a reader may set from an item's page: each choice its kind
 * has, and on a request every other label its type asks (VAN-3163), so a
 * value the mail did not say, or an agent read wrong, is put right there.
 */
import type { KindDef } from '../tracking/kinds.ts';
import { labelTitle } from '../tracking/label-guide.ts';
import { approverLabels, typeNamed } from '../tracking/request-types.ts';

/** What a field with no choices takes: words, a number, a day, or the email of who approves. */
export type Takes = 'text' | 'number' | 'date' | 'email';

/** One label as its control needs it. */
export interface SetLabel {
  readonly name: string;
  readonly title: string;
  readonly choices: readonly string[];
  readonly takes?: Takes;
  readonly several?: boolean;
  readonly hints?: Readonly<Record<string, string>>;
}

export function fieldsOf(def: Pick<KindDef, 'labels' | 'types'>, labels: Readonly<Record<string, unknown>>): readonly SetLabel[] {
  const type = typeNamed(def, labels['type']);
  const people = type ? approverLabels(type) : [];
  return def.labels.flatMap((l): SetLabel[] => {
    if (l.type === 'choice') return l.choices?.length ? [{ name: l.name, title: labelTitle(l), choices: l.choices, ...(l.several ? { several: true } : {}), ...(l.hints ? { hints: l.hints } : {}) }] : [];
    if (!type?.asks.includes(l.name)) return [];
    return [{ name: l.name, title: labelTitle(l), choices: [], takes: people.includes(l.name) ? 'email' : l.type === 'money' ? 'number' : l.type }];
  });
}
