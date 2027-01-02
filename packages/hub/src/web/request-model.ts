/**
 * A space's front door at /request/<space>, or /request/<PREFIX> (VAN-3029,
 * VAN-3103): the space's members and the filers it names (VAN-2027) file
 * a request: which of the space's types it is, a title, what they need, and
 * the labels that type asks (VAN-3155). It is a put of the kind, through
 * the same verb every door calls; triage sets the rest.
 */
import { APPROVER_LABEL, type KindLabel } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { scopeNamed } from '../scopes/repo.ts';
import { people, spaces } from '../shared/facts.ts';
import { spaceMail } from '../tracking/space-mail.ts';
import type { AskPlace, RequestDoor } from '../tracking/request-door.ts';
import type { KindDef } from '../tracking/kinds.ts';
import { labelTitle } from '../tracking/label-guide.ts';
import { approverLabels, typeTitle, type RequestType } from '../tracking/request-types.ts';
import type { RequestDraft } from '../tracking/request-drafts.ts';
import { LABEL_TEXT_MAX } from '../tracking/state.ts';
import type { AskedAbout } from './thing-page.ts';

/** One label a type asks, as a field. */
export interface AskedField {
  readonly name: string;
  readonly title: string;
  readonly type: KindLabel['type'];
  readonly hint?: string;
  readonly choices?: readonly { readonly value: string; readonly hint?: string }[];
  readonly min?: number;
  readonly max?: number;
  /** The most characters a text takes. */
  readonly length?: number;
  readonly required?: true;
  /** It names a person who approves the request, by email. */
  readonly person?: true;
  /** That person approves the request itself, and not its replies alone. */
  readonly approves?: true;
}

/** One type in the space's catalog. */
export interface AskedType {
  readonly name: string;
  readonly title: string;
  readonly hint?: string;
  readonly asks: readonly AskedField[];
  /** Who approves one before the team takes it on, beside anyone its asker names: emails and `team:<slug>`. */
  readonly approvers?: readonly string[];
  /** Everyone who may file in the space reads one, unless its asker files it private (VAN-3155). */
  readonly open?: true;
}

/** What one space asks of a request, once it is known which. */
export interface RequestForm {
  /** The kind a request is filed as. */
  readonly asks: { readonly address: string; readonly name: string };
  /** The space the request lands in. */
  readonly workspace: string;
  /** The scope that picks it up, by name, when the space serves one. */
  readonly scope: string | null;
  /** The types of request the space takes, in its kind's order; none when its kind has no list. */
  readonly types: readonly AskedType[];
  /** The person asked, by name, when the space is their own: their manager's request goes to them, and stays between the two. */
  readonly person?: string;
  /** The reader is on the space's team, so they may file for another person. */
  readonly team?: true;
  /** Where it takes requests by mail too (VAN-3155). */
  readonly mail?: string;
}

/** The page: one space's door, or the door with no space, where the words say which (VAN-3155 point 6). */
export interface RequestModel {
  readonly form?: RequestForm;
  /** With no space named: every place the reader may ask, to pick another than the one the hub finds. */
  readonly places?: readonly AskPlace[];
  /** The draft the form carries on with (VAN-3155 point 14). */
  readonly draft?: RequestDraft;
  /** The things of the catalog it is about, when it was opened from a thing's page. */
  readonly about?: readonly AskedAbout[];
}

/** A kind's label as a field someone who asks fills in. */
function fieldOf(l: KindLabel, person = false, approves = false): AskedField {
  return {
    name: l.name,
    title: labelTitle(l),
    type: l.type,
    ...(l.hint ? { hint: l.hint } : {}),
    ...(l.choices ? { choices: l.choices.map((value) => ({ value, ...(l.hints?.[value] ? { hint: l.hints[value] } : {}) })) } : {}),
    ...(l.min !== undefined ? { min: l.min } : {}),
    ...(l.max !== undefined ? { max: l.max } : {}),
    ...(l.type === 'text' ? { length: LABEL_TEXT_MAX } : {}),
    ...(l.required || person ? { required: true as const } : {}),
    ...(person ? { person: true as const } : {}),
    ...(approves ? { approves: true as const } : {}),
  };
}

/** The approvers a type names itself, without the ones its asker names in a label. */
const approvedBy = (t: Pick<RequestType, 'approvers'>): Pick<AskedType, 'approvers'> => {
  const approvers = (t.approvers ?? []).filter((a) => !a.startsWith(APPROVER_LABEL));
  return approvers.length ? { approvers } : {};
};

/** The catalog a request kind's page shows: each type, and the fields it asks. A request to a person is never open, whatever its type says. */
export const askedTypes = (def: Pick<KindDef, 'types' | 'labels'>, toPerson = false): AskedType[] =>
  (def.types ?? []).map((t) => ({ name: t.name, title: typeTitle(t), ...(t.hint ? { hint: t.hint } : {}), ...(t.open && !toPerson ? { open: true as const } : {}), asks: t.asks.flatMap((n) => def.labels.filter((l) => l.name === n).map((l) => fieldOf(l, approverLabels(t).includes(n), approverLabels({ approvers: t.approvers ?? [] }).includes(n)))), ...approvedBy(t) }));

/** What the space behind a door asks of a request, for a reader who may file there. */
export async function requestForm(ctx: AppContext, p: Principal, { kind, mine }: RequestDoor): Promise<RequestForm> {
  const at = (await spaces(ctx.db, p.orgId)).byId.get(kind.workspace_id);
  const owner = at?.kind === 'personal' && at.owner_user_id ? (await people(ctx.db, p.orgId)).byId.get(at.owner_user_id) : undefined;
  const person = at?.kind === 'personal' ? (owner?.displayName ?? owner?.email ?? at.name) : undefined;
  const scope = at?.scope ? ((await scopeNamed(ctx.db, p.orgId, at.scope))?.name ?? at.scope) : null;
  const mail = await spaceMail(ctx, kind.workspace_id);
  return { asks: { address: kind.address, name: kind.name }, workspace: at?.slug ?? '', scope, types: askedTypes(kind.definition, !!person), ...(person ? { person } : {}), ...(mine?.role === 'author' && !person ? { team: true as const } : {}), ...(mail ? { mail } : {}) };
}
