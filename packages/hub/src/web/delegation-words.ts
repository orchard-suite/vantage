/**
 * A delegation's terms in plain words, as the editor's side panel says
 * them while a person picks. Pure, so the app says them as the hub does.
 */
import type { ActStand, PolicyAct } from '../tracking/standing.ts';

/** A list in words: "a, b, and c". */
export const listed = (xs: readonly string[]): string => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`);

/** The terms in plain words: what it does alone, what it asks first, what it never does. */
export function plainWords(agent: string, where: string, ends: string, stands: Readonly<Partial<Record<PolicyAct, ActStand>>>, words: Readonly<Partial<Record<PolicyAct, string>>>): string[] {
  const of = (s: ActStand): string[] => (Object.keys(stands) as PolicyAct[]).filter((a) => stands[a] === s).map((a) => words[a] ?? a);
  const alone = of('alone');
  const ask = of('ask');
  const never = of('never');
  return [
    alone.length ? `${agent} may ${listed(alone)} without asking in ${where} until ${ends}.` : `${agent} asks before every action in ${where}.`,
    ...(ask.length ? [`It asks you before it would ${listed(ask)}.`] : []),
    ...(never.length ? [`It may never ${listed(never)}, not even by asking.`] : []),
    'Approvals always stay with people.',
  ];
}
