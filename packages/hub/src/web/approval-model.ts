/**
 * One approval that waits on the reader in another system (VAN-5013), as a
 * page of its own: who asked, why, its round and the approvals it has, and
 * the acts its system opens to the reader. Each act runs the record's own
 * row action for them through the catalog, so every rule stays with the
 * system that owns the approval. An act that asks for an input this page
 * does not draw, or that needs the reader's own sign-in there, sends the
 * reader to that system's page.
 */
import type { Approval, ApprovalAction, ApprovalInput } from '../catalog/ask.ts';
import { whyOf } from './approval-why.ts';
import { clockOf } from '../day.ts';
import type { Prose } from './desk-stage-model.ts';

/** An input the page draws: one line, several lines, a switch, or one value of a fixed list. */
export interface ApprovalField {
  readonly name: string;
  readonly label: string;
  readonly type: 'line' | 'text' | 'check' | 'pick';
  readonly required: boolean;
  readonly values?: readonly string[];
}

/** One act: a form of the inputs it asks, or a link to the owning system when it asks for what the page does not draw. */
export type ApprovalAct =
  | { readonly id: string; readonly title: string; readonly hint?: string; readonly primary: boolean; readonly fields: readonly ApprovalField[] }
  | { readonly id: string; readonly title: string; readonly out: string };

export type ApprovalModel =
  | {
      readonly found: true;
      readonly key: string;
      readonly source: string;
      readonly url?: string;
      readonly title: string;
      readonly facts: readonly (readonly [string, string])[];
      /** When it was asked, with its time in words. */
      readonly asked?: { readonly at: string; readonly text: string };
      readonly acts: readonly ApprovalAct[];
      readonly reason: Prose | null;
    }
  | { readonly found: false };

function field(name: string, def: ApprovalInput): ApprovalField | undefined {
  if (def.many) return undefined;
  const base = { name, label: def.title ?? name, required: def.required === true };
  if (def.type === 'string') return { ...base, type: 'line' };
  if (def.type === 'text' || def.type === 'markdown') return { ...base, type: 'text' };
  if (def.type === 'boolean') return { ...base, type: 'check', required: false };
  if (def.type === 'enum' && Array.isArray(def.values)) return { ...base, type: 'pick', values: def.values };
  return undefined;
}

function act(a: Approval, x: ApprovalAction, i: number): ApprovalAct | undefined {
  const fields = Object.entries(x.inputs).map(([name, def]) => field(name, def));
  // Only the person's own sign-in in the owning system makes it, so it opens there.
  if (x.ownSignIn || fields.some((f) => f === undefined)) return a.url ? { id: x.id, title: x.title, out: a.url } : undefined;
  return { id: x.id, title: x.title, ...(x.description ? { hint: x.description } : {}), primary: i === 0, fields: fields as ApprovalField[] };
}

export function approvalModel(a: Approval | undefined): ApprovalModel {
  if (!a) return { found: false };
  const at = new Date(a.requestedAt);
  const why = whyOf('ap-why', a);
  const facts: [string, string][] = [
    ...(a.kind ? [['Kind', a.kind] as [string, string]] : []),
    ...(a.requester ? [['Asked by', a.requester] as [string, string]] : []),
    ...why.facts,
    ...(a.needed ? [['Approvals', `${a.approvedBy.length} of ${a.needed}${a.approvedBy.length ? `: ${a.approvedBy.join(', ')}` : ''}`] as [string, string]] : []),
    ...(a.round && a.round > 1 ? [['Round', String(a.round)] as [string, string]] : []),
    ...(a.frees?.length ? [['Frees', a.frees.map((f) => `${f.key} (${f.title})`).join(', ')] as [string, string]] : []),
  ];
  return {
    found: true,
    key: a.key,
    source: a.source,
    ...(a.url ? { url: a.url } : {}),
    title: a.title,
    facts,
    ...(Number.isNaN(at.getTime()) ? {} : { asked: { at: at.toISOString(), text: clockOf(at) } }),
    acts: a.actions.map((x, i) => act(a, x, i)).filter((x): x is ApprovalAct => x !== undefined),
    // Each input is a fact above; the plan thing by thing and each long value, or the Markdown reason, show here.
    reason: why.html ? { html: why.html } : null,
  };
}
