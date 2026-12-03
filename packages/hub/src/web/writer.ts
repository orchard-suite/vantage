/**
 * Who wrote an activity line (VAN-5017): a person, an agent, or the hub
 * acting on proof. A history line names its writer first, as the hub's
 * event line says it (tracking/read.ts `eventLine`): `ada@example.com`,
 * `beacon on studio-mac for ada@example.com`, or `the hub`. The face it
 * draws is the grammar's: a person's round face, an agent's square face,
 * or a system's outline for proof.
 */
import { agentFace, personFace, systemFace } from './grammar.ts';

export type Writer = { readonly kind: 'person' | 'agent'; readonly label: string } | { readonly kind: 'proof' };

/** The writer a history line names before its first `:`. */
export function writerOf(text: string): Writer | undefined {
  const head = text.split(':')[0]!.split(' under ')[0]!.split(' accepting ')[0]!.trim();
  if (!head) return undefined;
  if (head === 'the hub') return { kind: 'proof' };
  const agent = /^(.+? on \S+) for (\S+)$/.exec(head) ?? /^(.+?) for (\S+@\S+)$/.exec(head);
  if (agent) return { kind: 'agent', label: agent[1]! };
  return /\s/.test(head) && !head.includes('@') ? undefined : { kind: 'person', label: head };
}

/** The writer's face, small, for the start of an activity line; nothing when the line names no writer. */
export function writerFace(text: string): string {
  const w = writerOf(text);
  if (!w) return '';
  if (w.kind === 'proof') return systemFace('Vantage', 'sm');
  return w.kind === 'agent' ? agentFace(w.label, false, 'sm') : personFace(w.label, 'sm');
}
