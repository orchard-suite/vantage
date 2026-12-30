/**
 * A kind's flow as the catalog shows it (VAN-3021): its stages, every move
 * its lifecycle draws, its delivery path (VAN-3059), and its gates
 * (VAN-2031), as text read from the same definition the gate enforces. An
 * item's evidence is each release, branch, and deployment that carried its
 * commits, read from its proof links.
 */
import { evidenceOf, type LifecycleMove, type LifecycleState } from '@vantage/model';
import { setsWords } from '../tracking/move-form.ts';

export interface KindFlow {
  readonly stages: string[];
  readonly lifecycle: string;
  readonly delivery_path: string;
  readonly gates: string[];
}

const who = (m: LifecycleMove): string => (m.who ?? ['author']).join(' or ');

function moveLine(m: LifecycleMove, text: (id: string) => string): string {
  const needs = m.needs?.length ? `, needs ${m.needs.join(', ')}` : '';
  const kind = m.approval ? `, an approval${m.self_approve === false ? ', self approval off' : ''}` : m.people === true ? ', people only' : m.agents ? ', agents only' : m.people ? `, people only where ${Object.entries(m.people).map(([l, v]) => `${l} is ${v.join(' or ')}`).join(', or ')}` : m.independent ? ', by someone other than the worker' : '';
  const form = m.form?.length ? `, asks for ${m.form.join(', ')}` : '';
  const sets = setsWords(m);
  // A step's move: who makes it follows the level its space and kind set (VAN-3135).
  const step = m.step ? `, the ${m.step} step: its space sets who makes it` : '';
  return `- ${text(m.from)} to ${text(m.to)}${m.label ? ` (${m.label})` : ''}: ${who(m)}${kind}${step}${needs}${form}${sets ? `, ${sets}` : ''}`;
}

/** The flow of a kind with these states and moves. */
export function kindFlow(states: readonly LifecycleState[], moves: readonly LifecycleMove[]): KindFlow {
  const text = (id: string): string => states.find((s) => s.id === id)?.text ?? id;
  const path = states.filter((s) => s.evidence?.length);
  return {
    stages: states.map((s) => `${s.id} (${s.class})`),
    lifecycle: moves.map((m) => moveLine(m, text)).join('\n'),
    delivery_path: path
      .map((s) => {
        const any = (s.evidence ?? []).map((e) => {
          const { kind, value } = evidenceOf(e);
          return `${kind} ${value}${e.undeployed ? ' (for code that never deploys)' : ''}`;
        });
        return `- ${s.text}: ${any.join(', or ')}`;
      })
      .join('\n'),
    gates: moves.filter((m) => m.approval).map((m) => `${text(m.from)} to ${text(m.to)}: ${who(m)}, self approval ${m.self_approve === false ? 'off' : 'allowed'}`),
  };
}

const EVIDENCE = /^(release|branch|deployed):([^@]+(?:\/[^@]+)+)@([^@]+)@([^@]+)@([0-9a-f]{7,64})$/;

/** One proof link as evidence, in words: `deployed production github.com/acme/shop@a1b2c3d4 2026-03-02`; undefined for any other link. */
export function evidenceText(target: string): string | undefined {
  const m = EVIDENCE.exec(target);
  if (!m) return undefined;
  const [, kind, repository, name, at, sha] = m as unknown as [string, string, string, string, string, string];
  return `${kind} ${name} ${repository}@${sha.slice(0, 8)} ${at.slice(0, 10)}`;
}
