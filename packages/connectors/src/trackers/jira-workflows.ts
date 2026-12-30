/**
 * Reads the workflows a Jira project's issue types follow (VAN-3175): each
 * transition, the statuses it leaves and enters, who Jira lets make it, and
 * every other rule on it in a few words, with what it asks for or sets where
 * a move of the hub's could (`jira-asks.ts`). A transition's who is a list of
 * lists: a person must be one of every list. A rule that joins who with
 * something else by "any of" is read as who alone, which is never wider than
 * Jira. People named by account are counted, never named. Jira answers
 * workflows only to an account that administers it or the project, so a
 * refusal is an answer here: why they were not read. It reads only.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import type { JiraSource } from './jira.ts';
import { doesOf, listed, readScreens, type FieldFacts, type JiraRule } from './jira-asks.ts';
import { SETUP_RULES_MAX, SETUP_TRANSITIONS_MAX, SETUP_WORKFLOWS_MAX, type SetupField, type SetupRule, type SetupTransition, type SetupWho, type SetupWorkflow } from './setup.ts';

interface JiraConditions {
  readonly operation?: 'ANY' | 'ALL';
  readonly conditions?: readonly JiraRule[];
  readonly conditionGroups?: readonly JiraConditions[];
}

interface JiraTransition {
  readonly id: string;
  readonly name: string;
  readonly type?: 'INITIAL' | 'GLOBAL' | 'DIRECTED';
  readonly links?: readonly { readonly fromStatusReference?: string }[];
  readonly toStatusReference?: string;
  readonly conditions?: JiraConditions | null;
  readonly validators?: readonly JiraRule[];
  readonly actions?: readonly JiraRule[];
  readonly triggers?: readonly JiraRule[];
  readonly transitionScreen?: JiraRule | null;
}

interface JiraWorkflow {
  readonly name: string;
  readonly statuses?: readonly { readonly statusReference: string }[];
  readonly transitions?: readonly JiraTransition[];
}

interface JiraWorkflows {
  readonly statuses?: readonly { readonly id: string; readonly statusReference: string }[];
  readonly workflows?: readonly JiraWorkflow[];
}

/** An issue type with the statuses its workflow holds. */
interface IssueType {
  readonly id: string;
  readonly name: string;
  readonly statuses: readonly { readonly id: string }[];
}

export interface ReadWorkflows {
  readonly workflows?: SetupWorkflow[];
  readonly unread?: string;
}

/** What a rule points to by id: roles, groups, fields, and forms with the fields each shows. */
interface Names {
  readonly roles: ReadonlyMap<string, string>;
  readonly groups: ReadonlyMap<string, string>;
  readonly fields: ReadonlyMap<string, string>;
  readonly facts: FieldFacts;
  readonly screens: ReadonlyMap<string, SetupField[] | string>;
}

/** The most lists of who one transition carries, and the most people in one. */
const WHO_LISTS_MAX = 20;
const WHO_MAX = 100;

/** What Jira does after every transition of its own accord: no rule a team wrote. */
const HOUSEKEEPING: ReadonlySet<string> = new Set(['system:update-issue-status', 'system:create-comment', 'system:update-issue-change-history', 'system:reindex-issue', 'system:fire-issue-event']);

const RULE_WORDS: Readonly<Record<string, string>> = {
  'system:check-field-value': 'compares a field with a value',
  'system:previous-status-condition': 'asks which statuses the ticket was in before',
  'system:previous-status-validator': 'asks which statuses the ticket was in before',
  'system:parent-or-child-blocking-condition': "asks for the status of the ticket's parent or parts",
  'system:parent-or-child-blocking-validator': "asks for the status of the ticket's parent or parts",
  'system:separation-of-duties': 'keeps off whoever made an earlier move',
  'system:jsd-approvals-block-until-approved': 'waits for an approval',
  'system:jsd-approvals-block-until-rejected': 'waits for an approval to be refused',
  'system:block-in-progress-approval': 'waits while an approval is open',
  'system:validate-field-value': 'checks a field',
  'system:proforma-forms-attached': 'asks for a form on the ticket',
  'system:proforma-forms-submitted': 'asks for the forms on the ticket to be sent',
  'system:change-assignee': 'changes the assignee',
  'system:copy-value-from-other-field': 'copies one field to another',
  'system:update-field': 'sets a field',
  'system:trigger-webhook': 'calls a webhook',
  'system:trigger-agent': 'starts an agent',
  'system:development-triggers': 'is made by a change in the code',
  'system:transition-screen': 'opens a form',
  'system:remind-people-to-update-fields': 'reminds people to fill fields',
};

/** The fields a rule names, under any of the names Jira gives the parameter. */
const FIELD_KEYS = ['fieldId', 'field', 'fieldKey', 'sourceFieldKey', 'targetFieldKey', 'fieldsRequired', 'remindingFieldIds', 'date1FieldKey', 'date2FieldKey'] as const;

/** A set of ids, for telling two apart. */
const marks = (all: readonly string[]): string => [...new Set(all)].sort().join();

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 3)}...` : s);

function ruleOf(part: SetupRule['part'], r: JiraRule, names: Names): SetupRule {
  const key = r.ruleKey ?? 'unknown';
  const fields = [...new Set(FIELD_KEYS.flatMap((k) => listed(r.parameters?.[k])))].map((id) => names.fields.get(id) ?? id);
  const says = RULE_WORDS[key] ?? `runs a rule of an app or of Jira (${key})`;
  const does = doesOf(r, names.facts, names.screens);
  const screen = part === 'screen' ? names.screens.get(r.parameters?.['screenId'] ?? '') : undefined;
  const unread = typeof screen === 'string' ? `, whose fields could not be read: ${screen}` : '';
  return { part, key: cut(key, 300), says: cut(`${says}${fields.length ? `: ${fields.join(', ')}` : ''}${unread}`, 500), ...(does ? { does } : {}) };
}

/** Who one rule lets through, as lists each of which must hold one, and what of the rule is not about who; undefined when it is not about who. */
function whoOf(r: JiraRule, names: Names): { readonly who: SetupWho[][]; readonly rules: SetupRule[] } | undefined {
  const p = r.parameters ?? {};
  if (r.ruleKey === 'system:restrict-from-all-users') return { who: [[{ is: 'rule', name: 'hidden from everyone' }]], rules: [] };
  if (r.ruleKey === 'system:check-permission-validator') return { who: listed(p['permissionKey']).map((k) => [{ is: 'permission', name: k }]), rules: [] };
  if (r.ruleKey !== 'system:restrict-issue-transition') return undefined;
  const accounts = listed(p['accountIds']);
  const people = accounts.filter((a) => a !== 'allow-assignee' && a !== 'allow-reporter').length;
  const field = (id: string): SetupWho => ({ is: 'field', id, name: cut(names.fields.get(id) ?? id, 300) });
  const any: SetupWho[] = [
    ...(accounts.includes('allow-assignee') ? [{ is: 'assignee' as const, name: 'the assignee' }] : []),
    ...(accounts.includes('allow-reporter') ? [{ is: 'reporter' as const, name: 'the reporter' }] : []),
    ...listed(p['roleIds']).map((id): SetupWho => ({ is: 'role', id, name: cut(names.roles.get(id) ?? id, 300) })),
    ...listed(p['groupIds']).map((id): SetupWho => ({ is: 'group', id, name: cut(names.groups.get(id) ?? id, 300) })),
    ...listed(p['permissionKeys']).map((k): SetupWho => ({ is: 'permission', name: k })),
    ...listed(p['allowUserCustomFields']).map(field),
    ...listed(p['groupCustomFields']).map((id): SetupWho => ({ is: 'group', id, name: cut(`the group in ${names.fields.get(id) ?? id}`, 300) })),
    ...(people ? [{ is: 'person' as const, name: people === 1 ? 'one person named by account' : `${people} people named by account` }] : []),
  ];
  const denied = listed(p['denyUserCustomFields']).map((id) => names.fields.get(id) ?? id);
  return {
    who: any.length ? [any.slice(0, WHO_MAX)] : [],
    rules: denied.length ? [{ part: 'condition', key: r.ruleKey, says: cut(`keeps off whoever these fields name: ${denied.join(', ')}`, 500) }] : [],
  };
}

const sameWho = (a: SetupWho, b: SetupWho): boolean => a.is === b.is && a.id === b.id && a.name === b.name;

/** Every way to take one list from each, joined: "any of" over lists that must all hold. */
function anyOf(parts: readonly SetupWho[][][]): SetupWho[][] {
  let out: SetupWho[][] = [[]];
  for (const lists of parts.filter((p) => p.length)) {
    out = out.flatMap((a) => lists.map((b) => [...a, ...b.filter((x) => !a.some((y) => sameWho(x, y)))].slice(0, WHO_MAX))).slice(0, WHO_LISTS_MAX);
  }
  return out.filter((l) => l.length);
}

function conditionsOf(c: JiraConditions | null | undefined, names: Names): { who: SetupWho[][]; rules: SetupRule[] } {
  if (!c) return { who: [], rules: [] };
  const parts = [
    ...(c.conditions ?? []).filter((r) => r.ruleKey).map((r) => whoOf(r, names) ?? { who: [], rules: [ruleOf('condition', r, names)] }),
    ...(c.conditionGroups ?? []).map((g) => conditionsOf(g, names)),
  ];
  const lists = parts.map((p) => p.who);
  return { who: c.operation === 'ANY' ? anyOf(lists) : lists.flat(), rules: parts.flatMap((p) => p.rules) };
}

/** Everything on a transition that is not about who makes it: its checks, what it does, what starts it, and its form. */
function rulesOf(t: JiraTransition, conditions: readonly SetupRule[], names: Names): SetupRule[] {
  return [
    ...conditions,
    ...(t.validators ?? []).filter((r) => r.ruleKey).flatMap((r) => whoOf(r, names)?.rules ?? [ruleOf('validator', r, names)]),
    ...(t.actions ?? []).filter((r) => r.ruleKey && !HOUSEKEEPING.has(r.ruleKey)).map((r) => ruleOf('action', r, names)),
    ...(t.triggers ?? []).filter((r) => r.ruleKey).map((r) => ruleOf('trigger', r, names)),
    ...(t.transitionScreen?.ruleKey ? [ruleOf('screen', t.transitionScreen, names)] : []),
  ].slice(0, SETUP_RULES_MAX);
}

function transitionOf(t: JiraTransition, idOf: (reference: string) => string, names: Names): SetupTransition | undefined {
  // The first move makes the ticket, and one that names no status stays where it is.
  if (t.type === 'INITIAL' || !t.toStatusReference) return undefined;
  const from = [...new Set((t.links ?? []).flatMap((l) => (l.fromStatusReference ? [idOf(l.fromStatusReference)] : [])))];
  if (t.type !== 'GLOBAL' && !from.length) return undefined;
  const c = conditionsOf(t.conditions, names);
  const who = [...c.who, ...(t.validators ?? []).flatMap((r) => whoOf(r, names)?.who ?? [])].slice(0, WHO_LISTS_MAX);
  const rules = rulesOf(t, c.rules, names);
  return { id: String(t.id), name: cut(t.name, 300), to: idOf(t.toStatusReference), ...(t.type === 'GLOBAL' ? {} : { from }), ...(who.length ? { who } : {}), ...(rules.length ? { rules } : {}) };
}

/** Every rule of a workflow's transitions, wherever Jira keeps it. */
function rulesIn(w: JiraWorkflow): JiraRule[] {
  const of = (c: JiraConditions | null | undefined): JiraRule[] => (c ? [...(c.conditions ?? []), ...(c.conditionGroups ?? []).flatMap(of)] : []);
  return (w.transitions ?? []).flatMap((t) => [...of(t.conditions), ...(t.validators ?? []), ...(t.actions ?? [])]);
}

export const refusal = (err: unknown): string => (err instanceof HttpError ? `Jira answered ${err.status}` : cut((err as Error).message, 200));

/** Reads the names of the roles, groups, and fields the workflows' rules point to; one Jira will not name keeps its id. */
async function namesFor(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, project: string, workflows: readonly JiraWorkflow[], facts: FieldFacts): Promise<Names> {
  const rules = workflows.flatMap(rulesIn);
  const ids = (keys: readonly string[]): string[] => [...new Set(rules.flatMap((r) => keys.flatMap((k) => listed(r.parameters?.[k]))))];
  const roles = new Map<string, string>();
  const groups = new Map<string, string>();
  const fields = facts.names;
  const quiet = async (what: string, read: () => Promise<void>): Promise<void> => {
    try {
      await read();
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      ctx.log.warn('jira workflow names not read', { what, error: (err as Error).message });
    }
  };
  const expected = [400, 401, 403, 404];
  const screens = await readScreens({ ctx, base, h, project }, workflows.flatMap((w) => (w.transitions ?? []).flatMap((t) => listed(t.transitionScreen?.parameters?.['screenId']))), facts, refusal);
  if (ids(['roleIds']).length) {
    await quiet('roles', async () => {
      const all = await fetchJson<Record<string, string>>(ctx, `${base}/rest/api/3/project/${project}/role`, { headers: h, expected });
      for (const [name, url] of Object.entries(all)) roles.set(url.split('/').at(-1)!, name);
    });
  }
  const groupIds = ids(['groupIds']);
  for (let i = 0; i < groupIds.length; i += 50) {
    await quiet('groups', async () => {
      const q = groupIds.slice(i, i + 50).map((id) => `groupId=${encodeURIComponent(id)}`).join('&');
      const page = await fetchJson<{ values?: readonly { readonly groupId: string; readonly name: string }[] }>(ctx, `${base}/rest/api/3/group/bulk?maxResults=50&${q}`, { headers: h, expected });
      for (const g of page.values ?? []) groups.set(g.groupId, g.name);
    });
  }
  const fieldIds = ids([...FIELD_KEYS, 'allowUserCustomFields', 'denyUserCustomFields', 'groupCustomFields']).filter((id) => id.startsWith('customfield_') && !fields.has(id));
  for (let i = 0; i < fieldIds.length; i += 50) {
    await quiet('fields', async () => {
      const q = fieldIds.slice(i, i + 50).map((id) => `id=${encodeURIComponent(id)}`).join('&');
      const page = await fetchJson<{ values?: readonly { readonly id: string; readonly name: string }[] }>(ctx, `${base}/rest/api/3/field/search?maxResults=50&${q}`, { headers: h, expected });
      for (const f of page.values ?? []) fields.set(f.id, f.name);
    });
  }
  return { roles, groups, fields, facts, screens };
}

/** The workflows the project's issue types follow, or why they were not read. */
export async function readJiraWorkflows(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, types: readonly IssueType[], facts: FieldFacts): Promise<ReadWorkflows> {
  const project = encodeURIComponent(ctx.config.project);
  const expected = [400, 401, 403, 404];
  const ids = new Map<string, string>();
  const follow = new Map<string, { readonly w: JiraWorkflow; readonly types: string[] }>();
  const missed: string[] = [];
  try {
    const { id } = await fetchJson<{ id: string }>(ctx, `${base}/rest/api/3/project/${project}`, { headers: h, expected });
    const ask = async (of: readonly IssueType[]): Promise<readonly JiraWorkflow[]> => {
      const r = await fetchJson<JiraWorkflows>(ctx, `${base}/rest/api/3/workflows`, { method: 'POST', headers: h, body: JSON.stringify({ projectAndIssueTypes: of.map((t) => ({ projectId: String(id), issueTypeId: t.id })) }), expected });
      for (const s of r.statuses ?? []) ids.set(s.statusReference, s.id);
      return r.workflows ?? [];
    };
    // One call answers every workflow and not who follows each: a type follows the one that holds its statuses, and is asked alone only where that is not one alone.
    const all = await ask(types);
    for (const t of types) {
      const own = marks(t.statuses.map((s) => s.id));
      const fits = all.filter((w) => marks((w.statuses ?? []).map((s) => ids.get(s.statusReference) ?? s.statusReference)) === own);
      const w = fits.length === 1 ? fits[0] : (await ask([t]))[0];
      if (!w) missed.push(t.name);
      else if (follow.has(w.name)) follow.get(w.name)!.types.push(t.name);
      else follow.set(w.name, { w, types: [t.name] });
    }
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { unread: refusal(err) };
  }
  if (!follow.size) return { unread: 'Jira named no workflow this account may see' };
  const found = [...follow.values()].slice(0, SETUP_WORKFLOWS_MAX);
  const names = await namesFor(ctx, base, h, project, found.map((x) => x.w), facts);
  const idOf = (reference: string): string => ids.get(reference) ?? reference;
  const workflows = found.map(({ w, types: of }): SetupWorkflow => {
    const all = w.transitions ?? [];
    const creates = all.filter((t) => t.type === 'INITIAL').flatMap((t) => rulesOf(t, conditionsOf(t.conditions, names).rules, names));
    return { name: cut(w.name, 300), types: of, transitions: all.flatMap((t) => transitionOf(t, idOf, names) ?? []).slice(0, SETUP_TRANSITIONS_MAX), ...(creates.length ? { creates: creates.slice(0, SETUP_RULES_MAX) } : {}) };
  });
  return { workflows, ...(missed.length ? { unread: cut(`Jira named no workflow this account may see for ${missed.join(', ')}`, 500) } : {}) };
}
