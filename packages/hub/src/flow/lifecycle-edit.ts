/**
 * Any kind's lifecycle as a person edits it in the one flow editor
 * (VAN-3062): its states, each with its name and class, and its moves,
 * each with who makes it, whether it is an approval, and whether it needs
 * a note. A delivery path has its own stage editor (shape.ts); this is the
 * editor for every other shape. What the form does not show (a state's
 * evidence or limit, a move's step or gates) stays as the kind had it, so
 * an edit never drops a rule it cannot see. The save refuses a change
 * that strands items or breaks setup, as every flow save does (impact.ts).
 */
import type { EvidenceEntry, LifecycleMove, LifecycleState, StateClass } from '@vantage/model';

export interface StateEdit {
  readonly id: string;
  readonly text: string;
  readonly class: StateClass;
  readonly description?: string | undefined;
  /** The named checks whose pass puts an item here (VAN-3063), among any other evidence it names. */
  readonly checks: readonly string[];
}

/** Who makes a move (VAN-3063): people only, agents only, or both. */
export type MoveBy = 'people' | 'agents' | 'both';

export interface MoveEdit {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  /** The roles that may make it, and proof: author, owner, holder, asker, proof, job, or a role the kind names. */
  readonly who: readonly string[];
  /** Whether people, agents, or both make it, within those roles. */
  readonly by: MoveBy;
  readonly approval: boolean;
  /** It needs a note. */
  readonly note: boolean;
}

export interface LifecycleEdit {
  readonly states: readonly StateEdit[];
  readonly moves: readonly MoveEdit[];
}

/** A kind's lifecycle as the editor holds it; a move a free lifecycle gives on its own is not the kind's to edit. */
export function editOf(states: readonly LifecycleState[], moves: readonly LifecycleMove[]): LifecycleEdit {
  return {
    states: states.map((s) => ({ id: s.id, text: s.text ?? s.id, class: s.class, ...(s.description ? { description: s.description } : {}), checks: (s.evidence ?? []).flatMap((e) => (e.check ? [e.check] : [])) })),
    moves: moves.filter((m) => !m.free).map((m) => ({ from: m.from, to: m.to, label: m.label ?? `${m.from} to ${m.to}`, who: (m.who ?? ['author']).filter((w) => w !== 'people' && w !== 'agents'), by: byOf(m), approval: !!m.approval, note: (m.needs ?? []).includes('note') })),
  };
}

/** Who makes a move as the hub reads it: its who, or the marks the hub laid from it. */
function byOf(m: LifecycleMove): MoveBy {
  const who = m.who ?? [];
  const people = m.people === true || (who.includes('people') && !who.includes('agents'));
  const agents = !!m.agents || (who.includes('agents') && !who.includes('people'));
  return people ? 'people' : agents ? 'agents' : 'both';
}

/** Who answers for a state (VAN-3064): the roles on the moves out of it, each once; proof answers for none. No moves out answer an empty list. */
export function ownersOf(moves: readonly Pick<MoveEdit, 'from' | 'who'>[], state: string): { readonly roles: readonly string[]; readonly proof: boolean } {
  const out = moves.filter((m) => m.from === state);
  return { roles: [...new Set(out.flatMap((m) => m.who.filter((w) => w !== 'proof')))], proof: out.some((m) => m.who.includes('proof')) };
}

/** A state's owners as the editor says them: who answers for it, or that proof alone moves it on. */
export function ownersText(o: ReturnType<typeof ownersOf>): string | undefined {
  if (o.roles.length) return `Answered for by ${o.roles.join(', ')}${o.proof ? ', or proof' : ''}`;
  return o.proof ? 'Proof moves it on' : undefined;
}

const ID = /^[a-z][a-z0-9-]*$/;

/** What keeps an edit from being saved, in plain words; none means it can be. */
export function editProblems(e: LifecycleEdit): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const s of e.states) {
    if (!s.text.trim()) out.push('Every state needs a name.');
    if (!ID.test(s.id)) out.push(`${s.text || s.id}: a state's id is a short name in lower case.`);
    if (ids.has(s.id)) out.push(`Two states share the id ${s.id}; give each its own.`);
    ids.add(s.id);
  }
  if (!e.states.some((s) => s.class === 'not-started')) out.push('A lifecycle needs a state where work has not started.');
  if (!e.states.some((s) => s.class === 'done')) out.push('A lifecycle needs a done state.');
  const seen = new Set<string>();
  for (const m of e.moves) {
    const name = m.label.trim() || `${m.from} to ${m.to}`;
    if (!ids.has(m.from) || !ids.has(m.to)) out.push(`The move ${name} names a state the lifecycle lacks.`);
    if (m.from === m.to) out.push(`The move ${name} goes nowhere: its from and to are the same state.`);
    if (!m.who.length) out.push(`The move ${name} needs someone who makes it.`);
    const k = `${m.from}>${m.to}>${name}`;
    if (seen.has(k)) out.push(`The move ${name} is drawn twice.`);
    seen.add(k);
  }
  return [...new Set(out)];
}

/** A state id from a name, unique among the others. The app runs this in the browser, so it imports nothing. */
export function stateId(text: string, taken: ReadonlySet<string>): string {
  const base =
    text
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^[^a-z]+|-$/g, '') || 'state';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** The states and moves an edit writes, each keeping what the kind had that the form does not show. */
export function lifecycleFrom(e: LifecycleEdit, before: { readonly states: readonly LifecycleState[]; readonly moves: readonly LifecycleMove[] }): { states: LifecycleState[]; moves: LifecycleMove[] } {
  const states = e.states.map((s): LifecycleState => {
    const { description: _, evidence: kept, ...was } = before.states.find((x) => x.id === s.id) ?? ({ id: s.id } as LifecycleState);
    const desc = s.description?.trim();
    const evidence: EvidenceEntry[] = [...(kept ?? []).filter((e) => !e.check), ...[...new Set(s.checks)].map((check) => ({ check }))];
    return { ...was, id: s.id, text: s.text.trim(), class: s.class, ...(desc ? { description: desc } : {}), ...(evidence.length ? { evidence } : {}) };
  });
  const moves = e.moves.map((m): LifecycleMove => {
    const label = m.label.trim();
    // The move it was, by its label, or, when only its label changed, as the one move between the two states.
    const pair = before.moves.filter((x) => !x.free && x.from === m.from && x.to === m.to);
    const alone = pair.length === 1 && e.moves.filter((x) => x.from === m.from && x.to === m.to).length === 1;
    const unnamed = `${m.from} to ${m.to}`;
    const was = pair.find((x) => (x.label ?? unnamed) === label) ?? (alone ? pair[0] : undefined);
    const { approval: _a, label: oldLabel, needs: oldNeeds, who: _w, people: oldPeople, agents: _g, ...rest } = was ?? ({ from: m.from, to: m.to } as LifecycleMove);
    const needs = [...new Set([...(oldNeeds ?? []).filter((n) => n !== 'note'), ...(m.note ? ['note'] : [])])];
    // People or agents alone is written in who (VAN-3063); a move for people where a label says so keeps that.
    const who = [...m.who.filter((w) => w !== 'people' && w !== 'agents'), ...(m.by === 'both' ? [] : [m.by])];
    const label2 = typeof oldPeople === 'object' && m.by === 'both' ? { people: oldPeople } : {};
    return { ...rest, from: m.from, to: m.to, ...(label && !(label === unnamed && was && oldLabel === undefined) ? { label } : {}), who, ...label2, ...(m.approval ? { approval: true } : {}), ...(needs.length ? { needs } : {}) };
  });
  return { states, moves };
}
