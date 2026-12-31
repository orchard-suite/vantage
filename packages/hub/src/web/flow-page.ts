/**
 * How a kind's work flows, on one page (VAN-3062): the path drawn first,
 * then each stage as the sentence the hub enforces, then, for the space's
 * leads (VAN-3179), the editor that writes the kind's own document; another
 * author reads who the leads are, and proposes a change to them. A
 * new kind starts from a template on its own page. The picture is drawn on
 * the server from the same states and moves the gate reads; the app draws
 * the page and runs the editor. A kind built on a base reads as its
 * difference from it (VAN-3179 point 3). Last, the steps a person does with
 * Sprout, each with its button and how this program does it (VAN-5043).
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindDef, KindRow } from '../tracking/kinds.ts';
import { planMove, stepJob } from '../tracking/plan-ready.ts';
import { asEntered, drawnMoves, showsProof } from '../tracking/proof-shows.ts';
import type { LifecycleMove, LifecycleState, ProofAct, StepLevel } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { chipsFor, gateText, railSvg } from '../flow/svg.ts';
import { templateSpec, type FlowSpec, type Template } from '../flow/shape.ts';
import { editOf, type LifecycleEdit } from '../flow/lifecycle-edit.ts';
import type { MoveActions } from '../flow/move-actions-shape.ts';
import type { RequestTypes } from '../flow/type-actions-shape.ts';
import { who } from './people.ts';
import { headKind, viewsOf, workHeadModel, workTabList, type WorkHeadModel } from './work-head.ts';
import type { Prose } from './desk-stage-model.ts';

export interface FlowPageModel {
  readonly kind: KindRow;
  /** The reader writes the space. */
  readonly author: boolean;
  /** The reader leads the space, so they change its kinds (VAN-3179). */
  readonly lead: boolean;
  /** The space's leads by address, for an author who does not lead it. */
  readonly leads: string;
  /** The path as the editor holds it, when the lifecycle is one it writes. */
  readonly spec?: FlowSpec | undefined;
  /** What the kind builds on, and how it differs from it; undefined for a kind on no base. */
  readonly base?: FlowBase | undefined;
  readonly counts: Readonly<Record<string, number>>;
  /** The organization's tiers, which a deployment on a path names (VAN-3171). */
  readonly tiers: readonly string[];
  readonly workspaceSelf: boolean;
  /** The kind document's head version, which a save starts from. */
  readonly version?: string | undefined;
  /** Who approves the plan here, at the stricter of the kind's and the space's levels (VAN-3135). */
  readonly plan?: StepLevel<'plan'> | undefined;
  /** The kind's document, to read or edit its YAML. */
  readonly documentUrl?: string | undefined;
  /** The Orrery actions each move starts, and those a lead may attach (VAN-3064); undefined where the hub reads no catalog. */
  readonly actions?: MoveActions | undefined;
  /** The kind document's saved versions, for an author to put one back. */
  readonly versions?: FlowVersions | undefined;
  /** The types of request an action fulfils, each with the action bound to it (VAN-3163); undefined for a kind with none. */
  readonly types?: RequestTypes | undefined;
  /** The rules the kind holds (VAN-3176), each with how it stands. */
  readonly kindRules?: FlowRules['list'] | undefined;
}

/** A kind's rules as its flow page lists them; a lead turns a stopped one on again. */
export interface FlowRules {
  readonly address: string;
  readonly lead: boolean;
  readonly list: readonly { readonly id: string; readonly name: string; readonly says: string; readonly stands: string; readonly state: 'on' | 'off' | 'stopped'; readonly copied?: true }[];
}

/** What a kind builds on (VAN-3179 point 3): its name, its flow page when the reader may open it, whether the kind draws its own steps, and each change against it. */
export interface FlowBase {
  readonly name: string;
  readonly href?: string | undefined;
  readonly own: boolean;
  /** Each change against the base, as a sentence; empty when the kind is the same as its base. */
  readonly lines: readonly string[];
}

/** A kind document's saved versions, newest first, each one a person may put back (VAN-3179 point 6). */
export interface FlowVersions {
  /** The document's id, which the restore call names. */
  readonly document: string;
  /** The version it holds now, which a put back starts from. */
  readonly head: string;
  readonly list: readonly FlowVersion[];
}

export interface FlowVersion {
  readonly id: string;
  /** When it was saved, as a card says it; `at` is the exact time. */
  readonly when: string;
  readonly at: string;
  readonly by: string;
  readonly message: string;
}

/** A kind's flow page: its space and its slug there. */
const flowHref = (ws: string, address: string): string => `/w/${encodeURIComponent(ws)}/flow/${encodeURIComponent(address.slice(address.indexOf('/') + 1))}`;
export { flowHref };

const join = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

/** Each stage after the first as the rule the hub keeps, in words. */
export function stageSentences(states: readonly LifecycleState[], moves: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>>, workspaceSelf: boolean): string[] {
  const path = states.filter((s) => s.class !== 'parked');
  const out: string[] = [];
  path.forEach((s, i) => {
    if (i === 0) return;
    const into = moves.filter((m) => m.to === s.id && path.findIndex((x) => x.id === m.from) < i && path.findIndex((x) => x.id === m.from) >= 0);
    const gate = into.find((m) => m.approval);
    if (gate) {
      const g = gateText(gate, roles, workspaceSelf);
      out.push(`<b>${escapeHtml(s.text)}</b> when ${who(g.who)} approves it; the person who submitted it ${g.self === 'never their own' ? 'never approves it' : 'may approve it'}.`);
    } else {
      const chips = chipsFor(s, into).map((c) => c.text);
      out.push(`<b>${escapeHtml(s.text)}</b> when ${escapeHtml(join(chips) || 'someone moves it')}${s.evidence?.some((e) => !e.check) ? ' carries every commit that names it' : ''}.`);
    }
    for (const back of moves.filter((m) => m.from === s.id && path.findIndex((x) => x.id === m.to) < i && m.approval)) out.push(`From <b>${escapeHtml(s.text)}</b>, ${escapeHtml((back.who ?? []).join(' or '))} may send it back to <b>${escapeHtml(path.find((x) => x.id === back.to)?.text ?? back.to)}</b> with a note; new evidence that carries the rework moves it on again.`);
  });
  return out;
}

/** The five-second answer: what ships the work, and who approves on the way. */
export function flowSummaryText(states: readonly LifecycleState[], moves: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>>): { readonly text: string; readonly nobody: boolean } {
  const done = states.find((s) => s.class === 'done');
  const gates = moves.filter((m) => m.approval && states.findIndex((s) => s.id === m.to) > states.findIndex((s) => s.id === m.from));
  const who = gates.map((g) => `${(g.who ?? []).join(' or ')} approves it at the ${states.find((s) => s.id === g.from)?.text ?? g.from} stage`);
  if (!done?.evidence?.length) return { text: `People move items to ${done?.text ?? 'done'}${moves.some((m) => (m.who ?? []).includes('proof')) ? ', and some move on their own' : ''}.`, nobody: false };
  const ships = chipsFor(done, []).map((c) => c.text);
  return { text: `Work is ${done.text.toLowerCase()} when ${join(ships)} carries every commit${who.length ? `, after ${join(who)}` : ''}.`, nobody: Object.entries(roles).some(([, v]) => !v.length) && gates.length > 0 };
}

/** The five-second answer for one kind: on one whose proof only shows, people move its items and code moves none (VAN-3170). */
export function kindSummary(def: KindDef): ReturnType<typeof flowSummaryText> {
  const at = asEntered(def, { states: def.states, moves: drawnMoves(def) });
  const s = flowSummaryText(at.states, at.moves, def.roles);
  return showsProof(def) ? { ...s, text: `${s.text} Code that lands shows beside them.` } : s;
}

/** Where an item's code is, for each stage whose evidence says it, on a kind whose proof only shows. */
export function codeSentences(def: KindDef): string[] {
  return def.states.filter((s) => s.evidence?.length).map((s) => `Its code reaches <b>${escapeHtml(s.text)}</b> when ${escapeHtml(join(chipsFor(s, []).map((c) => c.text)))}${s.evidence!.some((e) => !e.check) ? ' carries every commit that names it' : ''}.`);
}

/** What code does when it lands on a kind's items: the one setting its space's leads change (VAN-3170 point 6). */
export interface ProofSetting {
  readonly address: string;
  readonly act: ProofAct;
  /** The kind document's head version a save starts from; null for a list the hub ships, whose setting is kept on the list. */
  readonly version: string | null;
  /** The reader leads the space, so they may change it. */
  readonly edits: boolean;
  /** Where the kind draws a delivery path and only shows: the stage each piece of evidence says its code reached. */
  readonly reaches: readonly Prose[];
}

/** How a kind's work flows, as the app draws it: its head, the five-second answer, where its steps come from, the picture, each stage in words, and the editor for a lead of the space. */
export interface FlowView {
  readonly head: WorkHeadModel;
  readonly summary: { readonly text: string; readonly nobody: boolean };
  /** Where its steps come from: the base it builds on, or its own document when it builds on nothing. */
  readonly origin: FlowBase | { readonly document?: string };
  readonly self: string;
  /** The path, drawn on the server from the states and moves the gate reads. */
  readonly picture: string;
  /** Each stage after the first as the rule the hub keeps; the stage names are bold. */
  readonly rules: readonly Prose[];
  readonly proof: ProofSetting;
  readonly editor?: FlowEditorModel;
  /** For an author who does not lead the space: who changes these steps, and that a change they save is kept as a proposal (VAN-3179). */
  readonly leads?: string;
  /** Sprout's work at each step a person does with it (VAN-5043 point 7). */
  readonly sprout?: SproutStepsModel;
  /** The types of request an action fulfils (VAN-3163), for a kind that has any. */
  readonly types?: RequestTypes;
  /** The rules the kind holds (VAN-3176), for a kind that has any. */
  readonly kindRules?: FlowRules;
  /** The saved versions an author may put back. */
  readonly versions?: FlowVersions;
}

/** Sprout's work at the steps of a kind, as its flow page shows and edits it. */
export interface SproutStepsModel {
  readonly address: string;
  /** The kind document's head version a save starts from; null when the kind ships with the hub, which nobody edits. */
  readonly version: string | null;
  readonly author: boolean;
  readonly steps: readonly SproutStep[];
}

/** One step a person does with Sprout: its button, the program's instructions, and how it ends. */
export interface SproutStep {
  readonly state: string;
  readonly step: string;
  readonly button: string;
  readonly instructions: string;
  /** What Sprout reads with no instructions: the guide's topic. */
  readonly guide?: string;
  /** How the step ends and who may end it, in a line. */
  readonly ends?: string;
}

/** The steps a person does with Sprout, each with how it ends: at the plan's level, an agent or a person approves. */
export function sproutSteps(def: KindDef, plan: StepLevel<'plan'> | undefined): SproutStep[] {
  return def.states.flatMap((st) => {
    const job = stepJob(def, st.id);
    if (!job) return [];
    const approves = job.ends && planMove(def, st.id) ? ` Design approved by ${plan === 'person' ? 'a person, so Sprout asks before it' : 'the agent, so Sprout makes it on a shaped item'}.` : '';
    return [{ state: st.id, step: job.step, button: job.button, instructions: def.stepRules?.[st.id] ?? '', ...(job.guide ? { guide: job.guide } : {}), ...(job.ends ? { ends: `Ends with ${job.ends.label}, to ${job.ends.text}.${approves}` } : {}) }];
  });
}

/** What the editor starts from: the path as it holds it (null when the lifecycle is one it does not write), the templates, the organization's tiers, and the version a save starts from. */
export interface FlowEditorModel {
  readonly address: string;
  readonly version: string | null;
  readonly spec: FlowSpec | null;
  readonly templates: Readonly<Record<Template, FlowSpec>>;
  readonly tiers: readonly string[];
  readonly intro: string;
  readonly document?: string;
  /** The kind's states and moves, for the editor every lifecycle takes (lifecycle-edit.ts). */
  readonly lifecycle: LifecycleEdit;
  /** The roles the kind names, beside the built-in ones, for who makes a move. */
  readonly roles: readonly string[];
  /** The named checks the kind declares, which a stage may read (VAN-3063). */
  readonly checks: readonly string[];
  /** The Orrery actions each move starts, by `from>to`, and those the lead may attach. */
  readonly actions?: MoveActions;
}

export function flowView(ws: AccessibleWorkspace, wsName: string, m: FlowPageModel): FlowView {
  const k = m.kind;
  const def = k.definition;
  const kind = headKind(k);
  const steps = sproutSteps(def, m.plan);
  const entered = asEntered(def, { states: def.states, moves: drawnMoves(def) });
  const origin: FlowView['origin'] = m.base ?? (m.documentUrl ? { document: m.documentUrl } : {});
  return {
    // The lifecycle wears the head every view of the kind wears (VAN-5017).
    head: workHeadModel({ kind, spaceName: wsName, words: `The steps for ${k.name}`, tabs: workTabList(ws, kind, viewsOf(k), 'lifecycle') }),
    summary: kindSummary(def),
    origin,
    self: m.workspaceSelf ? 'Here, people can approve their own work unless a check turns it off.' : 'Here, nobody approves their own work at any check.',
    picture: railSvg({ ...entered, roles: def.roles, counts: m.counts, workspaceSelf: m.workspaceSelf }),
    rules: stageSentences(entered.states, entered.moves, def.roles, m.workspaceSelf).map((html) => ({ html })),
    proof: { address: k.address, act: showsProof(def) ? 'shows' : 'moves', version: k.document_id ? (m.version ?? null) : null, edits: m.lead, reaches: showsProof(def) ? codeSentences(def).map((html) => ({ html })) : [] },
    ...(m.author && !m.lead ? { leads: `Only the leads of this space change these steps: ${m.leads}. A change you save to its document is kept as a proposal for them.` } : {}),
    ...(m.lead
      ? {
          editor: {
            address: k.address,
            version: m.version ?? null,
            spec: m.spec ?? null,
            templates: { expedited: templateSpec('expedited'), gated: templateSpec('gated') },
            tiers: m.tiers,
            intro: m.spec ? 'Change what moves an item into each step, add or remove a test check, and say who approves. Nothing changes until you save.' : 'Change its states, what each one means, and the moves between them. Nothing changes until you save.',
            lifecycle: editOf(def.states, drawnMoves(def)),
            roles: Object.keys(def.roles),
            checks: Object.keys(def.checks ?? {}),
            ...(m.actions ? { actions: m.actions } : {}),
            ...(m.documentUrl ? { document: m.documentUrl } : {}),
          },
        }
      : {}),
    ...(m.types ? { types: m.types } : {}),
    ...(m.kindRules?.length ? { kindRules: { address: k.address, lead: m.lead, list: m.kindRules } } : {}),
    ...(m.author && m.versions && m.versions.list.length > 1 ? { versions: m.versions } : {}),
    ...(steps.length ? { sprout: { address: k.address, version: k.document_id ? (m.version ?? null) : null, author: m.lead, steps } } : {}),
  };
}

/** A new kind of work, from a template or on a kind the person can read: the space it is made in, and those kinds by space. */
export interface NewKindView {
  readonly workspace: string;
  readonly bases: readonly { readonly space: string; readonly kinds: readonly { readonly address: string; readonly name: string }[] }[];
}

export const FLOW_CSS = `
.fl-summary{font-size:var(--fs-l);margin:6px 0 0;max-width:820px}
.fl-rules{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;max-width:820px}
.fl-edit{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:4px 20px 18px;display:flex;flex-direction:column;gap:12px}
.fl-templates,.fl-adds,.fl-fixed,.fl-save{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.fl-templates .caps{font-size:var(--fs-s)}
.fl-stages{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.fl-stage-row{border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);padding:12px;display:grid;grid-template-columns:minmax(160px,220px) 1fr auto;gap:12px;align-items:start}
.fl-stage-row.gate{border-color:var(--warn-line);background:var(--warn-bg)}
.fl-stage-row .field{height:32px;width:100%}
.fl-ev{display:grid;grid-template-columns:130px minmax(140px,1fr) auto auto;gap:6px;align-items:center;margin-bottom:6px}
.fl-ev label,.fl-gate-opts label{display:flex;gap:6px;align-items:center;font-size:var(--fs-s)}
.fl-gate-opts{display:grid;grid-template-columns:140px 1fr;gap:6px 10px;align-items:center}
.fl-row-acts{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.fl-row-extra:empty{display:none}
.fl-state-row,.fl-move-row{border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);padding:10px;display:grid;gap:8px;align-items:center}
.fl-state-row{grid-template-columns:minmax(140px,200px) 130px minmax(0,1fr) auto}
.fl-move-row{grid-template-columns:minmax(100px,1fr) auto minmax(100px,1fr) minmax(100px,1fr) 150px minmax(100px,1fr) auto auto auto}
.fl-checks{display:flex;flex-wrap:wrap;gap:4px 12px;grid-column:1/-1}
.fl-checks label{display:flex;gap:6px;align-items:center;font-size:var(--fs-s)}
.fl-owners{grid-column:1/-1;color:var(--muted);font-size:var(--fs-s)}
.fl-actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;font-size:var(--fs-s);color:var(--muted)}
.fl-move-row label{display:flex;gap:6px;align-items:center;font-size:var(--fs-s)}
.fl-problems{margin:0;color:var(--warn-ink)}
.fl-impact{border:1px solid var(--warn-line);background:var(--warn-bg);border-radius:var(--r-m);padding:8px 14px}
.fl-impact h3{margin:0 0 4px;font-size:var(--fs-m)}
.fl-impact ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px}
.fl-impact li.bad{color:var(--bad-ink)}
.fl-versions ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-width:820px}
.fl-versions li{display:grid;grid-template-columns:minmax(120px,160px) minmax(0,1fr) auto;gap:12px;align-items:center;border-bottom:1px solid var(--line);padding:6px 0}
.fl-versions li span{color:var(--muted);font-size:var(--fs-s)}
.fl-kind-rules ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;max-width:820px}
.fl-kind-rules li{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;border-bottom:1px solid var(--line);padding:8px 0}
.fl-kind-rules li p{margin:4px 0;overflow-wrap:anywhere}
.fl-kind-rules .pill{margin-left:8px}
.fl-kind-rules small{color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.fl-types{margin-bottom:16px}
.fl-type{grid-template-columns:minmax(160px,1fr) minmax(0,1fr);align-items:start}
.fl-type .fl-field .field{width:100%}
.fl-type-at{display:flex;flex-direction:column;gap:6px;align-items:flex-start;min-width:0}
.fl-type-at .fl-field{width:100%}
.fl-proof{margin-bottom:16px}
.fl-proof>:is(.fl-picks,.fl-rules){margin:4px 16px 16px}
.fl-proof .fl-pick{align-items:flex-start}
.fl-new{display:flex;flex-direction:column;gap:12px;max-width:640px}
.fl-picks{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.fl-pick{display:flex;gap:10px;border:1px solid var(--line);border-radius:var(--r-m);padding:12px;background:var(--panel);cursor:pointer}
.fl-pick span span{display:block;color:var(--muted);font-size:var(--fs-s)}
.fl-field{display:flex;flex-direction:column;gap:4px}
.fl-sprout{margin-bottom:16px}
.fl-sprout-step{grid-template-columns:minmax(160px,220px) minmax(0,1fr);align-items:start}
.fl-sprout-step .fl-field:nth-of-type(2),.fl-sprout-step .fl-sprout-save,.fl-sprout-step .alert{grid-column:2}
.fl-sprout-step textarea.field{width:100%;min-height:120px;resize:vertical}
.fl-sprout-save{display:flex;gap:10px;align-items:center;justify-content:flex-end}
.fl-sprout-save small{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:760px){.fl-stage-row,.fl-state-row,.fl-move-row,.fl-type,.fl-sprout-step{grid-template-columns:1fr}.fl-sprout-step>*{grid-column:auto!important}.fl-ev{grid-template-columns:1fr 1fr}.fl-gate-opts{grid-template-columns:1fr}.fl-row-acts{justify-content:flex-start}}
`;
