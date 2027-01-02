/**
 * What a request may be filed with (VAN-3155). Someone who asks sets its
 * title, its body, its type, and the labels that type asks; the rest is
 * set in triage. An app that names a type for the person it files for is
 * held to that type's labels too. A new request takes its type's owner,
 * and one whose type lets the asker name an approver names a person who can
 * be one.
 */
import { APPROVER_LABEL } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { badRequest, forbidden } from '../http.ts';
import type { KindDef, KindRow } from './kinds.ts';
import { filedBare } from './needs-look.ts';
import { namedOwner } from './owner.ts';
import type { PutInput } from './write.ts';
import type { LabelValue, Owner } from './state.ts';
import { approverLabels, typeNamed, type RequestType } from './request-types.ts';

/** What triage sets, and an asker never does. */
const TRIAGED = ['tags', 'shares', 'parent', 'place', 'plan', 'owner', 'scope', 'delegate', 'revision', 'waits'] as const satisfies readonly (keyof PutInput)[];

const listed = (names: readonly string[]): string => names.join(', ');

/** What one type of request asks, for a refusal: its labels, or none. */
const asksOf = (t: RequestType): string => (t.asks.length ? `type ${t.name} asks ${listed(t.asks)}` : `type ${t.name} asks no labels`);

/** The labels sent that the type named does not ask, and what may be sent instead. */
function beyond(def: KindDef, labels: NonNullable<PutInput['labels']>): { readonly stray: string[]; readonly takes: string } {
  const type = typeNamed(def, labels['type']);
  const stray = Object.keys(labels).filter((n) => n !== 'type' && !type?.asks.includes(n));
  const types = def.types ?? [];
  return { stray, takes: type ? asksOf(type) : types.length ? `labels.type names one of ${listed(types.map((t) => t.name))}, and ${types.map(asksOf).join('; ')}` : 'this kind has no types' };
}

/** Refuses anything a filer sends past the title, the body, the type, and what the type asks, and says what the type asks. */
export function holdFiler(kind: KindRow, input: PutInput): void {
  const { stray, takes } = beyond(kind.definition, input.labels ?? {});
  const set = [...TRIAGED.filter((k) => input[k] !== undefined), ...stray.map((n) => `label ${n}`)];
  if (set.length) throw forbidden(`a ${kind.address} request is filed with its title, its body, its type, and what that type asks; its ${listed(set)} ${set.length === 1 ? 'is' : 'are'} set in triage. ${takes}`);
}

/** Holds an app that names a type to the labels the type asks. One that names none files as it did before a request had types. */
export function holdApp(kind: KindRow, labels: PutInput['labels']): void {
  if (!typeNamed(kind.definition, labels?.['type'])) return;
  const { stray, takes } = beyond(kind.definition, labels!);
  if (stray.length) throw badRequest(`a ${kind.address} request of a type is filed with the labels that type asks, not ${listed(stray)}; ${takes}`);
}

/** Who owns a new request by its type; undefined where the type names nobody, or somebody who has left. */
export async function typeOwner(db: Db, orgId: string, def: KindDef, labels: Readonly<Record<string, LabelValue | null>>): Promise<Owner | undefined> {
  const named = typeNamed(def, labels['type'])?.owner;
  return named ? namedOwner(db, orgId, named) : undefined;
}

/**
 * Holds the approver an asker names to a person who can answer: someone in
 * the organization, and never the asker. `set` is what this write says; on
 * a change, only a label it touches is judged, and one left blank on an
 * item filed with no type stands: its words named nobody, and its approval
 * holds it until a person does (VAN-3163).
 */
export async function checkNamedApprovers(db: Db, orgId: string, def: KindDef, labels: Readonly<Record<string, LabelValue | null>>, askerId: string | null, set: Readonly<Record<string, unknown>> = { type: true }, itemId?: string): Promise<void> {
  const type = typeNamed(def, labels['type']);
  if (!type) return;
  for (const name of approverLabels(type)) {
    if (set['type'] === undefined && set[name] === undefined) continue;
    const said = String(labels[name] ?? '').trim();
    if (!said && itemId && (await filedBare(db, itemId))) continue;
    if (!said) throw badRequest(`a request of type ${type.name} names who approves it: put their email in the label ${name}`);
    const who = said.startsWith('team:') ? undefined : await namedOwner(db, orgId, said);
    if (!who) throw badRequest(`the label ${name} names who approves this request, and this organization has no person ${said}; name them by email`);
    if (who.id === askerId) throw badRequest(`the label ${name} names who approves this request, and nobody approves their own; name someone else`);
  }
}

/** Refuses a kind one of whose types names an owner or an approver the organization does not have, as its file is saved. */
export async function checkTypeOwners(db: Db, orgId: string, def: KindDef): Promise<void> {
  for (const t of def.types ?? []) {
    const named = [...(t.owner ? [{ who: t.owner, as: 'its owner' }] : []), ...(t.approvers ?? []).filter((a) => !a.startsWith(APPROVER_LABEL)).map((who) => ({ who, as: 'an approver' })), ...(t.replyApprovers ?? []).filter((a) => !a.startsWith(APPROVER_LABEL)).map((who) => ({ who, as: 'an approver of its replies' }))];
    for (const { who, as } of named) if (!(await namedOwner(db, orgId, who))) throw badRequest(`type ${t.name} of kind ${def.name} names ${who} as ${as}, and this organization has no such ${who.startsWith('team:') ? 'team' : 'person'}`);
  }
}
