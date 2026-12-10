/**
 * A kind's flow as a person sets it up (VAN-3062): the path an item walks,
 * stage by stage, and what puts it in each. It is read from the kind's
 * lifecycle and written back as one, so the picture, the editor, and the
 * gate read the same states and moves. Planned, building, and in delivery
 * open every path; then each stage is reached by evidence (VAN-3059) or by
 * an approval (VAN-2031); the last is done. A lifecycle of any other shape
 * is drawn but not edited here.
 */
import { evidenceOf, slug, type EvidenceEntry, type LifecycleMove, type LifecycleState } from '@vantage/model';

/** What puts an item in a stage. */
export type StageEntry =
  | { readonly by: 'evidence'; readonly evidence: readonly EvidenceEntry[] }
  | { readonly by: 'approval'; readonly role: string; readonly approvers: readonly string[]; readonly selfApprove: boolean; readonly sendBack: boolean };

export interface Stage {
  readonly id: string;
  readonly text: string;
  readonly entry: StageEntry;
  readonly description?: string | undefined;
}

/** The stages past in delivery, in order; the last one is done. */
export interface FlowSpec {
  readonly stages: readonly Stage[];
}

export const TEMPLATES = ['expedited', 'gated'] as const;
export type Template = (typeof TEMPLATES)[number];

/** The shipped base each template builds on, so a new kind follows it until someone changes its path. */
export const TEMPLATE_BASE: Readonly<Record<Template, string>> = { expedited: 'delivery-expedited', gated: 'delivery-gated' };

const OPENING = ['planned', 'building', 'delivery'] as const;

/** Roles every kind has, which name their people themselves; a gate may name one. */
const BUILT_IN: readonly string[] = ['author', 'owner', 'holder'];

export function templateSpec(t: Template): FlowSpec {
  const shipped = (evidence: EvidenceEntry[]): Stage => ({ id: 'shipped', text: 'Shipped', entry: { by: 'evidence', evidence } });
  if (t === 'expedited') return { stages: [shipped([{ deployment: 'production' }, { release: '**', undeployed: true }])] };
  return {
    stages: [
      { id: 'test', text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } },
      { id: 'validated', text: 'Validated', entry: { by: 'approval', role: 'approver', approvers: [], selfApprove: true, sendBack: true } },
      shipped([{ branch: 'release/*' }, { deployment: 'production' }]),
    ],
  };
}

/** A test gate as the editor adds it: a deployment to test, then an approver's yes. */
export function testGate(taken: ReadonlySet<string>): Stage[] {
  const id = (base: string): string => (taken.has(base) ? `${base}-${[...taken].filter((x) => x.startsWith(base)).length + 1}` : base);
  return [
    { id: id('test'), text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } },
    { id: id('validated'), text: 'Validated', entry: { by: 'approval', role: 'approver', approvers: [], selfApprove: true, sendBack: true } },
  ];
}

const has = (m: LifecycleMove, who: string): boolean => (m.who ?? ['author']).includes(who);

/** The path a kind's lifecycle draws, or undefined when it is not one this editor writes. */
export function specOf(states: readonly LifecycleState[], moves: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>>): FlowSpec | undefined {
  const path = states.filter((s) => s.class !== 'parked');
  if (path.length < 4 || OPENING.some((id, i) => path[i]?.id !== id) || path[path.length - 1]!.class !== 'done') return undefined;
  const between = (from: string, to: string): LifecycleMove | undefined => moves.find((m) => m.from === from && m.to === to);
  const stages: Stage[] = [];
  for (let i = 3; i < path.length; i++) {
    const s = path[i]!;
    const prev = path[i - 1]!.id;
    const m = between(prev, s.id);
    if (!m) return undefined;
    if (m.approval) {
      const role = (m.who ?? ['author'])[0]!;
      stages.push({ id: s.id, text: s.text, description: s.description, entry: { by: 'approval', role, approvers: [...(roles[role] ?? [])], selfApprove: m.self_approve !== false, sendBack: !!moves.find((x) => x.from === prev && x.to === 'building' && x.approval) } });
    } else if (has(m, 'proof') && s.evidence?.length) {
      stages.push({ id: s.id, text: s.text, description: s.description, entry: { by: 'evidence', evidence: s.evidence } });
    } else return undefined;
  }
  return { stages };
}

/** Problems that keep a path from being saved, in plain words; none means it can be. */
export function specProblems(spec: FlowSpec): string[] {
  const out: string[] = [];
  const last = spec.stages[spec.stages.length - 1];
  if (!last) return ['A path needs at least one stage after in delivery: the one that ships it.'];
  if (last.entry.by !== 'evidence') out.push(`${last.text} ships the work, so evidence must put an item there, not an approval.`);
  const ids = new Set<string>(OPENING);
  for (const s of spec.stages) {
    if (!s.text.trim()) out.push('Every stage needs a name.');
    if (ids.has(s.id)) out.push(`Two stages share the name ${s.text}; give each its own.`);
    ids.add(s.id);
    if (s.entry.by === 'evidence' && !s.entry.evidence.length) out.push(`${s.text} needs at least one piece of evidence: a branch, a release tag, or a deployment.`);
    if (s.entry.by === 'evidence') for (const e of s.entry.evidence) if (!evidenceOf(e).value.trim()) out.push(`${s.text} has a piece of evidence with nothing named.`);
    if (s.entry.by === 'approval' && !/^[a-z][a-z0-9-]*$/.test(s.entry.role)) out.push(`${s.text}: the approvers' role is a short name in lower case, such as approver or qa.`);
  }
  for (let i = 1; i < spec.stages.length; i++) if (spec.stages[i]!.entry.by === 'approval' && spec.stages[i - 1]!.entry.by === 'approval') out.push(`${spec.stages[i]!.text} follows another approval; put evidence between two gates.`);
  return out;
}

/** A stage id from its name, unique among the others. */
export function stageId(text: string, taken: ReadonlySet<string>): string {
  const base = slug(text).replace(/[^a-z0-9-]/g, '-').replace(/^[^a-z]+/, '') || 'stage';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export interface WrittenFlow {
  readonly states: LifecycleState[];
  readonly moves: LifecycleMove[];
  readonly roles: Record<string, string[]>;
}

/** The lifecycle a path draws: its states, every move, and the roles its gates name. */
export function lifecycleOf(spec: FlowSpec, opening: readonly LifecycleState[] = []): WrittenFlow {
  const open = (id: (typeof OPENING)[number], text: string, cls: LifecycleState['class'], description: string): LifecycleState => {
    const was = opening.find((s) => s.id === id);
    return { id, text: was?.text ?? text, class: cls, ...(was?.description ?? description ? { description: was?.description ?? description } : {}) };
  };
  const states: LifecycleState[] = [
    open('planned', 'Planned', 'not-started', ''),
    open('building', 'Building', 'in-progress', 'Its commits show work under way'),
    open('delivery', 'In delivery', 'in-progress', 'Its part is done, and it waits for evidence that its commits were delivered'),
  ];
  const moves: LifecycleMove[] = [
    { from: 'planned', to: 'building', label: 'work starts', who: ['proof'] },
    { from: 'planned', to: 'delivery', label: 'report done', who: ['author'], needs: ['note'] },
    { from: 'building', to: 'delivery', label: 'report done', who: ['author'], needs: ['note'] },
  ];
  const roles: Record<string, string[]> = {};
  let prev = 'delivery';
  spec.stages.forEach((s, i) => {
    const last = i === spec.stages.length - 1;
    const desc = s.description?.trim();
    if (s.entry.by === 'evidence') {
      states.push({ id: s.id, text: s.text.trim(), class: last ? 'done' : 'in-progress', ...(desc ? { description: desc } : {}), evidence: s.entry.evidence.map((e) => ({ ...e })) });
      moves.push({ from: prev, to: s.id, label: last ? 'shipped' : `reached ${s.text.trim().toLowerCase()}`, who: ['proof'] });
    } else {
      const e = s.entry;
      states.push({ id: s.id, text: s.text.trim(), class: last ? 'done' : 'in-progress', ...(desc ? { description: desc } : {}) });
      moves.push({ from: prev, to: s.id, label: 'approve', who: [e.role], approval: true, ...(e.selfApprove ? {} : { self_approve: false }) });
      if (e.sendBack) moves.push({ from: prev, to: 'building', label: 'send back', who: [e.role], approval: true, ...(e.selfApprove ? {} : { self_approve: false }), needs: ['note'] });
      // A built-in role (author: anyone who writes the workspace; owner: the item's owner) names its people itself.
      if (!BUILT_IN.includes(e.role)) roles[e.role] = [...new Set([...(roles[e.role] ?? []), ...e.approvers.map((a) => a.trim()).filter(Boolean)])];
    }
    prev = s.id;
  });
  // Proof never reopens done work (VAN-3130): a person does, with a note.
  const done = spec.stages[spec.stages.length - 1];
  if (done) moves.push({ from: done.id, to: 'building', label: 'reopen', who: ['author'], people: true, needs: ['note'] });
  states.push({ id: 'dropped', text: 'Dropped', class: 'parked' });
  moves.push({ from: 'planned', to: 'dropped', label: 'drop', who: ['author'], needs: ['note'] }, { from: 'building', to: 'dropped', label: 'drop', who: ['author'], needs: ['note'] }, { from: 'dropped', to: 'planned', label: 'restore', who: ['author'], needs: ['note'] });
  return { states, moves, roles };
}
