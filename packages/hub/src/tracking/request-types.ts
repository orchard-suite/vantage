/**
 * The types of request a kind takes (VAN-3155), as the hub enforces them:
 * data on the one request kind, never a kind for each. A kind that lists
 * its own types takes exactly those, and one that lists none takes its
 * base's. The `type` label holds the one a request is, so its values are
 * the list's names.
 */
import { APPROVER_LABEL, REQUEST_NATURES, type Document, type KindLabel, type RequestNature } from '@vantage/model';
import { badRequest } from '../http.ts';
import { typeSaid } from './kind-words.ts';
import { labelLines } from './label-guide.ts';
import type { KindDef } from './kinds.ts';

/** How a type follows up on a question nobody answered: two numbers, and never a rule. */
export interface FollowUp {
  readonly days: number;
  readonly tries: number;
}

export interface RequestType {
  readonly name: string;
  readonly title?: string;
  readonly hint?: string;
  readonly nature: RequestNature;
  /** The labels its form asks, in order: what a filer sets, and nothing else. */
  readonly asks: readonly string[];
  /** Who owns a new one: a person by email, or `team:<slug>`. */
  readonly owner?: string;
  /** Who approves one before it may be accepted: a person by email, `team:<slug>`, or `label:<name>` for the person the asker names there. */
  readonly approvers?: readonly string[];
  /** Who approves each public reply before it is sent, named as approvers are (VAN-3163 point 4). */
  readonly replyApprovers?: readonly string[];
  /** When whoever asked does not answer: how many working days each wait lasts, and how many follow-ups are written (VAN-3163 point 5). */
  readonly followUp?: FollowUp;
  /** Its requests are open; private when absent. */
  readonly open?: true;
  /** The triage job answers a new one from the space's help pages, where one does (VAN-3155 point 6). */
  readonly answers?: true;
  /** Accepting one starts an action in the catalog that does the work (VAN-3163 point 6). Which action is the catalog's to say. */
  readonly fulfilledBy?: 'action';
}

type Block = NonNullable<Document['kind']>;

/** The types a kind takes: the list it names, its base's, or its base's under the values of a `type` label it wrote itself. */
export function layTypes(k: Block, root: string | undefined, base: readonly RequestType[] | undefined): readonly RequestType[] | undefined {
  const own = k.labels?.find((l) => l.name === 'type');
  if (k.types) {
    if (root !== 'request') throw badRequest(`kind ${k.name} lists types, which only a kind built on request takes (guide#types-of-request)`);
    if (own) throw badRequest(`kind ${k.name} lists its types and a label named type; leave the label out, its values are the types' names`);
    return k.types.map((t) => ({ name: t.name, ...(t.title ? { title: t.title } : {}), ...(t.hint ? { hint: t.hint } : {}), nature: t.nature, asks: t.asks ?? [], ...(t.owner ? { owner: t.owner } : {}), ...(t.approvers ? { approvers: t.approvers } : {}), ...(t.reply_approvers ? { replyApprovers: t.reply_approvers } : {}), ...(t.follow_up ? { followUp: t.follow_up } : {}), ...(t.open ? { open: true as const } : {}), ...(t.answers ? { answers: true as const } : {}), ...(t.fulfilled_by ? { fulfilledBy: t.fulfilled_by } : {}) }));
  }
  if (!own || !base) return base;
  // A type label written before types were a list: a value its base knows is that type, and any other is weighed, as a change is.
  return (own.choices ?? []).map((name) => base.find((t) => t.name === name) ?? { name, ...(own.hints?.[name] ? { hint: own.hints[name] } : {}), nature: 'change', asks: [] });
}

/** A kind's labels with `type` taking its values, and when each applies, from the kind's types. */
export function typeLabel(labels: readonly KindLabel[], types: readonly RequestType[]): KindLabel[] {
  const { hints: _was, ...held } = labels.find((l) => l.name === 'type') ?? { name: 'type', type: 'choice' as const, title: 'Type' };
  const hints = Object.fromEntries(types.flatMap((t) => (t.hint ? [[t.name, t.hint]] : [])));
  const label: KindLabel = { ...held, choices: types.map((t) => t.name), ...(Object.keys(hints).length ? { hints } : {}) };
  return labels.some((l) => l.name === 'type') ? labels.map((l) => (l.name === 'type' ? label : l)) : [...labels, label];
}

/** The labels of a type that hold an approver its asker names, of the request or of its replies. */
export const approverLabels = (t: Pick<RequestType, 'approvers' | 'replyApprovers'>): string[] => [...new Set([...(t.approvers ?? []), ...(t.replyApprovers ?? [])].flatMap((a) => (a.startsWith(APPROVER_LABEL) ? [a.slice(APPROVER_LABEL.length)] : [])))];

/** An approver as a type's line says it. */
const approverSaid = (a: string): string => (a.startsWith(APPROVER_LABEL) ? `the person named in ${a.slice(APPROVER_LABEL.length)}` : a);

/** What a type's approvers must hold to: each named once, one the asker names in a text label the type asks, and a lifecycle an approval holds something up in. */
function checkApprovers(def: KindDef, t: RequestType): void {
  for (const list of [t.approvers ?? [], t.replyApprovers ?? []]) if (new Set(list).size !== list.length) throw badRequest(`type ${t.name} names an approver twice`);
  for (const n of approverLabels(t)) {
    if (!t.asks.includes(n)) throw badRequest(`type ${t.name} takes its approver from the label ${n}, which it does not ask; add ${n} to its asks`);
    if (def.labels.find((l) => l.name === n)?.type !== 'text') throw badRequest(`type ${t.name} takes its approver from the label ${n}, which holds no person's email; make ${n} a text label`);
  }
  if (!t.approvers) return;
  const accepts = def.moves.filter((m) => (m.needs ?? []).some((n) => n.split('|').includes('work')));
  if (!accepts.length) throw badRequest(`type ${t.name} names approvers, and no move of kind ${def.name} needs the work named, so nothing would wait for them; keep the accept its base draws`);
  if (accepts.some((m) => !def.moves.some((d) => d.from === m.from && d.label === 'decline'))) throw badRequest(`type ${t.name} names approvers, and kind ${def.name} draws no decline beside its accept for an approver's no; keep the decline its base draws`);
}

/** What a kind's own list must hold to: each type named once, and each asking labels the kind has, with every label a new item must carry among them. */
export function checkTypes(def: KindDef): void {
  const types = def.types ?? [];
  if (new Set(types.map((t) => t.name)).size !== types.length) throw badRequest(`kind ${def.name} names a type twice`);
  const may = def.labels.map((l) => l.name).filter((n) => n !== 'type');
  for (const t of types) {
    const stray = t.asks.filter((n) => !may.includes(n));
    if (stray.length) throw badRequest(`type ${t.name} asks ${stray.join(', ')}, which kind ${def.name} does not have as a label; its labels: ${may.join(', ')}`);
    if (new Set(t.asks).size !== t.asks.length) throw badRequest(`type ${t.name} asks a label twice`);
    const owed = def.labels.filter((l) => l.required && l.name !== 'type' && !t.asks.includes(l.name)).map((l) => l.name);
    if (owed.length) throw badRequest(`every new ${def.name} names ${owed.join(', ')}, and type ${t.name} does not ask ${owed.length === 1 ? 'it' : 'them'}, so nobody could file one; add ${owed.length === 1 ? 'it' : 'them'} to its asks`);
    if (t.answers && t.nature !== 'question') throw badRequest(`type ${t.name} answers from the help pages, and it is a ${t.nature}; only a type whose nature is question does`);
    checkApprovers(def, t);
  }
}

/** The type a request is, by its `type` label; undefined while it has none. */
export const typeNamed = (def: Pick<KindDef, 'types'>, name: unknown): RequestType | undefined => def.types?.find((t) => t.name === name);

/** Whether accepting a request with these labels starts an action in the catalog, by its type. */
export const byAction = (def: Pick<KindDef, 'types'>, labels: Readonly<Record<string, unknown>>): boolean => typeNamed(def, labels['type'])?.fulfilledBy === 'action';

/** Whether a request is open to everyone who may file in its space: it was filed or made open, and its type is open now. One whose type is not named is private. */
export const isOpen = (def: Pick<KindDef, 'types'>, item: { readonly open: boolean; readonly labels: Readonly<Record<string, unknown>> }): boolean => item.open && typeNamed(def, item.labels['type'])?.open === true;

/** A type as people read it. */
export function typeTitle(t: Pick<RequestType, 'name' | 'title'>): string {
  return t.title ?? typeSaid(t.name);
}

/** What sort of ask an item is, by its kind's list. One of a kind with no list is what its type label says, and anything else is a change. */
export function natureOf(def: Pick<KindDef, 'types'> | undefined, type: unknown): RequestNature {
  return (def && typeNamed(def, type)?.nature) ?? (def?.types ? undefined : REQUEST_NATURES.find((n) => n === type)) ?? 'change';
}

/** What a list of requests tells an agent to do before it files one there. */
export const beforeFiling = (space: string): string => `before you file, see what already answers it, and what a filing would hear of its words; nothing is filed: vantage_find {"query": "<title>\\n\\n<body>", "in": "request/${space}"} (guide#help-pages)`;

/** What a type does when its asker does not answer, as its line says it. */
const followSaid = ({ days, tries }: FollowUp): string => `a question with no answer in ${days} working day${days === 1 ? '' : 's'} gets a follow-up drafted, ${tries === 1 ? 'once' : `${tries} times at most`}, then its owner says what becomes of it`;

/** A type on one line of its kind's outline: what it is, what it asks, who owns it, who approves it, and whether it is open. */
export const typeLine = (t: RequestType): string => `  ${t.name}${t.title ? ` "${t.title}"` : ''} (${t.nature}, ${t.open ? 'open' : 'private'}): asks ${t.asks.length ? t.asks.join(', ') : 'no labels'}${t.owner ? `; ${t.owner} owns a new one` : ''}${t.approvers ? `; waits for ${t.approvers.map(approverSaid).join(', ')} to approve it` : ''}${t.replyApprovers ? `; each public reply waits for ${t.replyApprovers.map(approverSaid).join(', ')} to approve its words` : ''}${t.followUp ? `; ${followSaid(t.followUp)}` : ''}${t.fulfilledBy ? '; accepting one starts its action' : ''}${t.answers ? '; the triage job answers a new one from the help pages, where one does' : ''}${t.hint ? `. ${t.hint}` : ''}`;

/** A kind's form in words, for an agent that files for its person: each type, then each label the types ask, with what it takes and whether a request can go without it. */
export function formLines(def: Pick<KindDef, 'types' | 'labels'>): string[] {
  const types = def.types ?? [];
  if (!types.length) return [];
  const asked = def.labels.filter((l) => l.name !== 'type' && types.some((t) => t.asks.includes(l.name)));
  const field = (l: KindLabel): string[] => {
    const approve = types.filter((t) => approverLabels(t).includes(l.name)).map((t) => t.name);
    const [first, ...values] = labelLines(l);
    return [`  ${first}${approve.length ? `; ${approve.join(', ')} needs it: the email of who approves, never your person` : ''}`, ...values.map((v) => `  ${v}`)];
  };
  return [
    'types of request, by the type label (guide#types-of-request):',
    ...types.map(typeLine),
    ...(asked.length ? ['what the types ask, as labels; a value your person has not told you is theirs to say, so ask them for a needed one and leave out the rest:', ...asked.flatMap(field)] : []),
  ];
}
