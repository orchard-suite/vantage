/**
 * Reads a Jira project's automation rules for its mirror (VAN-3176), each
 * as the plain steps `setup.ts` names. Jira answers a rule as a tree of
 * parts, each a type and a value; a part with a form becomes a step in the
 * tracker's own names, and one with none becomes the words for it, so the
 * hub can say which step stopped a rule. A condition holds for every part
 * after it, so what follows one sits inside it. A part that reaches past
 * Jira keeps its words alone: its address, its headers, and its text stay
 * in Jira, since any of them may hold a secret. Only a Jira administrator
 * may read the rules; any other account's refusal is said, never a failed
 * setup. It reads only.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../connector.ts';
import { cronOf } from './jira-cron.ts';
import { JIRA_FIELD_NAMES, type JiraSource } from './jira.ts';
import { linkTypeOf } from './ticket.ts';
import { SETUP_AUTOMATIONS_MAX, type SetupAutomation, type SetupStart, type SetupStatus, type SetupStep, type SetupPerson, type TrackerSetup } from './setup.ts';

type Json = Record<string, unknown>;

interface Part {
  readonly component?: string;
  readonly type?: string;
  readonly value?: unknown;
  readonly children?: readonly Part[] | null;
  readonly conditions?: readonly Part[] | null;
}

interface JiraRule {
  readonly name?: string;
  readonly canOtherRuleTrigger?: boolean;
  readonly trigger?: Part;
  readonly components?: readonly Part[];
}

interface Summaries {
  readonly data?: readonly { readonly uuid: string; readonly name?: string; readonly state?: string; readonly ruleScopeARIs?: readonly string[] }[];
  readonly links?: { readonly next?: string | null };
}

/** How a rule's parts name things: each id's name, as far as the site gives one. */
export interface JiraNames {
  readonly project: { readonly id: string; readonly key: string };
  readonly statuses: ReadonlyMap<string, string>;
  readonly types: ReadonlyMap<string, string>;
  readonly priorities: ReadonlyMap<string, string>;
  /** A link type as `outward:<id>` or `inward:<id>`, to the words it reads as. */
  readonly links: ReadonlyMap<string, string>;
  /** A custom field's option by its id, once `optionIds` were read. */
  readonly options: ReadonlyMap<string, string>;
}

/** The parts that reach past Jira, in words. */
const OUTSIDE: Readonly<Record<string, string>> = {
  'jira.issue.outgoing.email': 'sends an email',
  'action.send-templated-email': 'sends an email',
  'jira.issue.outgoing.webhook': 'sends a web request',
  'slack.notification': 'posts to Slack',
  'msteams.notification': 'posts to Microsoft Teams',
  'twilio.notification.sms': 'sends a text message',
};

/** The parts with no form here, in words; any other reads as its own type. */
const NO_FORM: Readonly<Record<string, string>> = {
  'jira.issue.clone': 'copies an issue',
  'jira.issue.delete': 'deletes an issue',
  'jira.issue.link': 'links the issue to another',
  'jira.issue.add.watcher': 'changes who watches the issue',
  'jira.create.variable': 'keeps a value in a variable',
  'jira.lookup.issues': 'looks up other issues',
  'jira.version.create': 'makes a version',
  'jira.version.release': 'releases a version',
  'jira.user.condition': 'asks what group or role a person is in',
  'jira.incoming.webhook': 'starts on a web request from outside',
  'jira.issue.event.trigger:deleted': 'starts when an issue is deleted',
  'jira.issue.event.trigger:moved': 'starts when an issue moves between projects',
  'jira.sla.threshold.trigger': 'starts when an SLA is close or missed',
};

const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Json => (isJson(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
const none = (words: string): { none: string } => ({ none: words.slice(0, 300) });

/** A smart value alone in its text, `{{issue.priority.name}}`, as its path; undefined for any other text. */
const smartAlone = (text: string | undefined): string | undefined => /^\s*\{\{\s*([^{}]+?)\s*\}\}\s*$/.exec(text ?? '')?.[1];

/** A field as a rule's part names it, by the name a ticket carries it under. */
function fieldOf(given: unknown): string | undefined {
  const id = str(obj(given)['value']) ?? str(given);
  return id === undefined || !id ? undefined : (JIRA_FIELD_NAMES[id] ?? id);
}

/** A field as JQL names it. */
const JQL_IDS: Readonly<Record<string, string>> = { 'Issue Type': 'issuetype', Status: 'status', Assignee: 'assignee', Reporter: 'reporter', Resolution: 'resolution', project: 'project', parent: 'parent' };
const jqlField = (field: string): string => JQL_IDS[field] ?? `"${field.replace(/"/g, '')}"`;
const jqlText = (v: string): string => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** The ids of custom options a rule's parts compare with or set, which only their own read names. */
export function optionIds(rule: JiraRule): string[] {
  const out = new Set<string>();
  const add = (field: string | undefined, v: unknown): void => {
    if (!field?.startsWith('customfield_')) return;
    for (const x of Array.isArray(v) ? v : [v]) {
      const o = obj(x);
      if (o['type'] !== 'ID') continue;
      for (const id of idsIn(o['value'])) if (/^\d+$/.test(id)) out.add(id);
    }
  };
  const walk = (p: Part): void => {
    const v = obj(p.value);
    add(str(obj(v['selectedField'])['value']), v['compareValue']);
    for (const op of list(v['operations'])) add(str(obj(obj(op)['field'])['value']) ?? str(obj(op)['fieldId']), obj(op)['value']);
    for (const c of [...(p.children ?? []), ...(p.conditions ?? [])]) walk(c);
  };
  for (const c of rule.components ?? []) walk(c);
  return [...out];
}

/** The values of a compare: one, or several written as JSON in a text. */
function idsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((x) => str(x) ?? []);
  const text = str(value);
  if (text === undefined) return [];
  if (!text.trimStart().startsWith('[')) return [text];
  try {
    return list(JSON.parse(text)).flatMap((x) => str(x) ?? []);
  } catch {
    return [text];
  }
}

/** Reads one rule's parts into steps by the names given. */
class Reader {
  constructor(private readonly n: JiraNames) {}

  /** A value's name: what a type of reference names, or undefined when only its id is known. */
  private named(field: string, type: unknown, value: string): string | undefined {
    if (type !== 'ID') return value;
    if (field === 'project') return value === this.n.project.id ? this.n.project.key : value;
    if (field === 'Assignee' || field === 'Reporter') return value;
    const by = field === 'Status' ? this.n.statuses : field === 'Issue Type' ? this.n.types : field === 'Priority' ? this.n.priorities : this.n.options;
    return by.get(value) ?? (/^\d+$/.test(value) ? undefined : value);
  }

  /** The statuses a trigger or a move names, by name. */
  private statuses(given: unknown): string[] | undefined {
    const names = list(given).map((s) => this.named('Status', obj(s)['type'], str(obj(s)['value']) ?? ''));
    return names.some((x) => !x) ? undefined : (names as string[]);
  }

  /** What starts the rule; several events are several starts. */
  starts(t: Part | undefined, name: string): SetupStart[] {
    const type = t?.type ?? '';
    const v = obj(t?.value);
    const event = (key: string): SetupStart => {
      switch (key) {
        case 'created':
          return { on: 'created' };
        case 'commented':
          return { on: 'noted' };
        case 'assigned':
          return { on: 'changed', fields: ['Assignee'] };
        case 'updated':
          return { on: 'changed' };
        case 'linked':
          return { on: 'linked' };
        default:
          return none(NO_FORM[`jira.issue.event.trigger:${key}`] ?? `starts on the event ${key}`);
      }
    };
    if (type === 'jira.issue.event.trigger:transitioned') {
      const [from, to] = [this.statuses(v['fromStatus']), this.statuses(v['toStatus'])];
      if (!from || !to) return [none('starts on a move between statuses this project does not have')];
      return [{ on: 'moved', ...(from.length ? { from } : {}), ...(to.length ? { to } : {}) }];
    }
    if (type.startsWith('jira.issue.event.trigger:')) return [event(type.slice('jira.issue.event.trigger:'.length))];
    if (type === 'jira.multiple.issue.event') return list(v['events']).map((e) => event((str(obj(e)['event']) ?? '').replace(/^issue_/, '')));
    if (type === 'jira.issue.field.changed') {
      const fields = list(v['fields']).flatMap((f) => fieldOf(f) ?? []);
      if (!fields.length) return [{ on: 'changed' }];
      const rest = fields.filter((f) => f !== 'Status');
      return [...(rest.length < fields.length ? [{ on: 'moved' as const }] : []), ...(rest.length ? [{ on: 'changed' as const, fields: rest }] : [])];
    }
    if (type === 'jira.jql.scheduled') {
      const at = cronOf(obj(v['schedule']));
      if ('none' in at) return [none(at.none)];
      const mode = str(v['executionMode']);
      if (mode === 'nosearch') return [{ at: at.cron }];
      if (v['processIssuesInBulk'] === true) return [none('handles every issue its time finds in one go')];
      const find = str(v['jql'])?.trim() ?? '';
      return find.includes('{{') ? [none('starts on a query that holds smart values')] : [{ at: at.cron, find }];
    }
    if (type.startsWith('jira.manual.trigger')) {
      if (list(v['inputPrompts']).length || v['inputFromUsers'] === true) return [none('asks the person who starts it for values')];
      if (list(v['groups']).length) return [none('lets only some groups start it')];
      return [{ press: name.slice(0, 60) }];
    }
    return [none(NO_FORM[type] ?? `starts on ${type || 'nothing it names'}`)];
  }

  /** What a condition asks, as JQL, or as JQL every part of the issue must match; `none` names one with no form. */
  private asks(c: Part): { jql?: string; parts?: string } | { none: string } {
    const v = obj(c.value);
    if (c.type === 'jira.jql.condition') {
      const jql = (typeof c.value === 'string' ? c.value : (str(v['jql']) ?? '')).trim();
      return jql.includes('{{') ? none('asks a query that holds smart values') : { jql };
    }
    if (c.type === 'jira.issue.condition') return this.compares(v);
    if (c.type === 'jira.issues.related.condition') {
      const jql = str(v['compareJql'])?.trim() ?? '';
      if (['subtasks', 'stories'].includes(str(v['relatedType']) ?? '') && v['operator'] === 'allmatch' && jql && !jql.includes('{{')) return { parts: jql };
      return none(`asks whether related issues (${str(v['relatedType']) ?? 'any'}) ${v['operator'] === 'allmatch' ? 'all match' : 'are there'}`);
    }
    if (c.type === 'jira.comparator.condition') {
      const path = /^(?:triggerIssue|issue)\.([^.()]+?)(?:\.(?:name|value|displayName|key))?$/i.exec(smartAlone(str(v['first'])) ?? '')?.[1];
      const second = str(v['second']) ?? '';
      const eq = v['operator'] === 'EQUALS' ? '=' : /^NOT_EQUALS?$/.test(str(v['operator']) ?? '') ? '!=' : undefined;
      if (!path || !eq || second.includes('{{')) return none(`compares ${str(v['first']) ?? 'a value'} with a value`);
      const field = jqlField(fieldOf(path.toLowerCase()) ?? path);
      return { jql: second ? `${field} ${eq} ${jqlText(second)}` : `${field} ${eq === '=' ? 'is' : 'is not'} EMPTY` };
    }
    return none(NO_FORM[c.type ?? ''] ?? `asks ${c.type ?? 'something it does not name'}`);
  }

  private compares(v: Json): { jql: string } | { none: string } {
    const field = fieldOf(v['selectedField']);
    if (!field) return none('asks about a field it does not name');
    const f = jqlField(field);
    const how = str(v['comparison']) ?? '';
    if (how === 'EMPTY') return { jql: `${f} is EMPTY` };
    if (how === 'NOT_EMPTY') return { jql: `${f} is not EMPTY` };
    const want = obj(v['compareValue']);
    const values = idsIn(want['value']).map((x) => this.named(field, want['type'], x));
    if (!values.length || values.some((x) => x === undefined || x.includes('{{'))) return none(`asks whether ${field} is a value only its id names`);
    const all = (values as string[]).map(jqlText);
    if (how === 'EQUALS') return { jql: `${f} = ${all[0]}` };
    if (/^NOT_EQUALS?$/.test(how)) return { jql: `${f} != ${all[0]}` };
    if (how === 'ONE_OF' || how === 'CONTAINS_ANY') return { jql: `${f} in (${all.join(', ')})` };
    if (how === 'NOT_ONE_OF' || how === 'CONTAINS_NONE') return { jql: `${f} not in (${all.join(', ')})` };
    return none(`asks whether ${field} ${how.toLowerCase().replace(/_/g, ' ')} a text`);
  }

  /** Several conditions at once: all of them, or any of them. */
  private asksAll(cs: readonly Part[], any: boolean): { jql?: string; parts?: string } | { none: string } {
    const each = cs.map((c) => this.asks(c));
    const lost = each.find((x): x is { none: string } => 'none' in x);
    if (lost) return lost;
    const asked = each as { jql?: string; parts?: string }[];
    const jql = asked.flatMap((x) => (x.jql ? [x.jql] : []));
    const parts = asked.flatMap((x) => (x.parts ? [x.parts] : []));
    if ((any && parts.length && asked.length > 1) || parts.length > 1) return none('asks about related issues beside another question');
    return { ...(jql.length ? { jql: jql.length > 1 ? jql.map((q) => `(${q})`).join(any ? ' OR ' : ' AND ') : jql[0]! } : {}), ...(parts.length ? { parts: parts[0]! } : {}) };
  }

  /** The parts of a rule in order; what follows a condition sits inside it. `away` is whether the steps land on another issue than the one that set the rule off. */
  steps(parts: readonly Part[], away = false): SetupStep[] {
    const out: SetupStep[] = [];
    for (const [i, c] of parts.entries()) {
      if (c.type === 'jira.condition.container.block') {
        const [first] = this.blocks(c.children ?? [], away);
        if (first) out.push(first);
      } else if (c.component === 'CONDITION') {
        const ask = this.asks(c);
        out.push('none' in ask ? ask : { ask, then: this.steps(parts.slice(i + 1), away) });
        return out;
      } else if (c.component === 'BRANCH') out.push(this.branch(c));
      else out.push(...this.act(c, away));
    }
    return out;
  }

  /** The blocks of an if and its else: the first whose conditions hold is made. */
  private blocks(blocks: readonly Part[], away: boolean): SetupStep[] {
    const [b, ...rest] = blocks;
    if (!b) return [];
    const then = this.steps(b.children ?? [], away);
    if (!b.conditions?.length) return then.length > 1 ? [{ each: 'item', then }] : then;
    const ask = this.asksAll(b.conditions, str(obj(b.value)['conditionMatchType']) === 'ANY');
    if ('none' in ask) return [ask];
    const other = this.blocks(rest, away);
    return [{ ask, then, ...(other.length ? { else: other } : {}) }];
  }

  private branch(c: Part): SetupStep {
    const v = obj(c.value);
    const kind = str(v['relatedType']) ?? '';
    const jql = str(v['jql'])?.trim() ?? '';
    if (jql.includes('{{')) return none('works on the issues of a query that holds smart values');
    const find = jql ? { find: jql } : {};
    if (kind === 'current') return { each: 'item', then: this.steps(c.children ?? []) };
    if (kind === 'parent' || kind === 'epic') return { each: 'parent', then: this.steps(c.children ?? [], true) };
    if (kind === 'subtasks' || kind === 'stories') return { each: 'parts', ...find, then: this.steps(c.children ?? [], true) };
    if (kind === 'linked') return { each: 'links', links: list(v['linkTypes']).flatMap((x) => this.n.links.get(str(x) ?? '') ?? str(x) ?? []), then: this.steps(c.children ?? [], true) };
    return none(kind === 'recentlycreated' ? 'works on the issue it just made' : kind === 'jql' ? 'works on the issues a query finds' : `works on issues related by ${kind || 'nothing it names'}`);
  }

  private act(c: Part, away: boolean): SetupStep[] {
    const v = obj(c.value);
    switch (c.type) {
      case 'codebarrel.action.log':
        return [];
      case 'jira.issue.transition': {
        const to = obj(v['destinationStatus']);
        const name = to['type'] === 'COPY' ? undefined : this.named('Status', to['type'], str(to['value']) ?? '');
        const sets = this.sets(v);
        if (!name) return [none(to['type'] === 'COPY' ? "moves the issue to another issue's status" : 'moves the issue by a transition it does not name by its status')];
        return [...sets, { move: name }];
      }
      case 'jira.issue.assign':
        return [this.assigns(v)];
      case 'jira.issue.edit':
        return this.sets(v);
      case 'jira.issue.comment':
        return [{ note: (typeof c.value === 'string' ? c.value : (str(v['comment']) ?? '')).slice(0, 4000) }];
      case 'jira.issue.create':
        return [this.creates(v, away)];
      case 'jira.issue.create.subtasks':
        return list(v['subtasks']).map((s) => {
          const type = this.n.types.get(str(obj(s)['type']) ?? '');
          return { file: { ...(type ? { type } : {}), part: true, set: [{ field: 'Summary', value: str(obj(s)['summary']) ?? '' }] } };
        });
      case 'jira.issue.outgoing.email': {
        const who = [...list(v['to']), ...list(v['cc']), ...list(v['bcc'])].map((x): SetupPerson | undefined => {
          const [type, value] = [obj(x)['type'], str(obj(x)['value'])];
          if (type === 'COPY') return value === 'assignee' || value === 'reporter' ? value : undefined;
          return value && !value.includes('{{') && type !== 'GROUP' && type !== 'ROLE' ? { id: value.slice(0, 200) } : undefined;
        });
        const say = [str(v['subject']), plain(str(v['body']) ?? '')].filter((x) => x).join('\n\n');
        return who.length && who.every((w): w is SetupPerson => w !== undefined) && say ? [{ tell: { who, say: say.slice(0, 4000) } }] : [{ outside: OUTSIDE['jira.issue.outgoing.email']! }];
      }
      default: {
        const outside = OUTSIDE[c.type ?? ''];
        return [outside ? { outside } : none(NO_FORM[c.type ?? ''] ?? `runs ${c.type ?? 'a step it does not name'}`)];
      }
    }
  }

  private assigns(v: Json): SetupStep {
    const how = str(v['assignType']);
    if (how === 'UNASSIGN' || how === 'UNASSIGNED') return { give: 'nobody' };
    const who = obj(v['assignee']);
    const from = str(obj(v['fieldToCopy'])['value']) ?? str(v['fieldToCopy']) ?? (who['type'] === 'COPY' ? str(who['value']) : undefined) ?? smartAlone(str(v['smartValue']) ?? str(who['value']));
    if (from) {
      if (/^(?:(?:triggerIssue|issue)\.)?reporter(?:\.accountId)?$/i.test(from)) return { give: 'reporter' };
      if (/^initiator(?:\.accountId)?$/i.test(from) || from === 'triggerUser') return { give: 'actor' };
      return none(`gives the issue to whoever ${from} names`);
    }
    const id = str(who['value']);
    return id && who['type'] !== 'SMART' ? { give: { id } } : none(`gives the issue to someone by ${(how ?? 'a way it does not name').toLowerCase().replace(/_/g, ' ')}`);
  }

  /** What an operation sets its field to: a text, null to clear it, or undefined when only its id names the value. */
  private setTo(field: string, op: Json): string | null | undefined {
    const v = op['value'];
    if (op['type'] === 'COPY') {
      const from = fieldOf(obj(v)['sourceField']);
      const issue = str(obj(v)['sourceIssue']) === 'trigger' ? 'triggerIssue' : str(obj(v)['sourceIssue']) === 'current' ? 'issue' : undefined;
      return from && issue ? `{{${issue}.${from}}}` : undefined;
    }
    if (op['type'] !== 'SET') return undefined;
    if (v === null || v === undefined || v === '') return null;
    if (Array.isArray(v)) {
      const each = v.map((x) => (isJson(x) ? this.named(field, x['type'], str(x['value']) ?? '') : str(x)));
      return !each.length ? null : each.some((x) => !x) ? undefined : each.join(', ');
    }
    if (isJson(v)) return v['type'] === 'COPY' ? undefined : this.named(field, v['type'], str(v['value']) ?? '');
    return str(v);
  }

  private sets(v: Json): SetupStep[] {
    if (v['advancedFields']) return [none('sets fields by a JSON of its own')];
    const out: SetupStep[] = [];
    const set: { field: string; value: string | null }[] = [];
    for (const raw of list(v['operations'])) {
      const op = obj(raw);
      const field = fieldOf(op['field']) ?? fieldOf(op['fieldId']);
      if (!field) return [none('sets a field it does not name')];
      if (field === 'Assignee') {
        const w = op['value'];
        if (op['type'] === 'COPY') out.push(this.assigns({ fieldToCopy: obj(w)['sourceField'] }));
        else out.push(this.assigns(w === null || w === undefined || (isJson(w) && !w['value']) ? { assignType: 'UNASSIGN' } : { assignee: isJson(w) ? w : { type: 'ID', value: w } }));
        continue;
      }
      if (field === 'issuelinks' || field === 'comment') return [none(field === 'comment' ? 'writes a comment as it changes fields' : 'links the issue to another')];
      const value = this.setTo(field, op);
      if (value === undefined) return [none(op['type'] === 'SET' || op['type'] === 'COPY' ? `sets ${field} to a value only its id names` : `adds to or takes from ${field}`)];
      set.push({ field, value });
    }
    return [...(set.length ? [{ set }] : []), ...out];
  }

  private creates(v: Json, away: boolean): SetupStep {
    let type: string | undefined;
    let part = false;
    const kept: unknown[] = [];
    for (const raw of list(v['operations'])) {
      const op = obj(raw);
      const field = fieldOf(op['field']) ?? fieldOf(op['fieldId']);
      const to = obj(op['value']);
      const copied = to['type'] === 'COPY';
      if (field === 'project') {
        if (!copied && str(to['value']) !== this.n.project.id && str(to['value']) !== this.n.project.key) return none('makes an issue in another project');
      } else if (field === 'Issue Type') {
        type = copied ? undefined : this.named('Issue Type', to['type'], str(to['value']) ?? '');
        if (!copied && !type) return none('makes an issue of a type this project does not have');
      } else if (field === 'parent' || str(op['fieldType'])?.endsWith('gh-epic-link')) {
        if (!copied || (away && to['value'] === 'trigger')) return none('makes an issue under one it names itself');
        part = true;
      } else if (field === 'issuelinks') {
        const words = this.n.links.get(str(to['linkType']) ?? '');
        if (away || !words || linkTypeOf(words) !== 'relates') return none(`links the issue it makes${words ? ` by ${words}` : ''}`);
        kept.push({ field: 'issuelinks', type: 'SET', value: 'relates' });
      } else if (obj(op)['value'] !== null || op['type'] === 'COPY') kept.push(raw);
    }
    const relates = kept.some((x) => obj(x)['field'] === 'issuelinks');
    const sets = this.sets({ ...v, operations: kept.filter((x) => obj(x)['field'] !== 'issuelinks') });
    const lost = sets.find((s): s is { none: string } => 'none' in s);
    if (lost) return lost;
    const set = sets.flatMap((s) => ('set' in s ? s.set : []));
    const give = sets.find((s): s is { give: SetupPerson } => 'give' in s)?.give;
    return { file: { ...(type ? { type } : {}), ...(part ? { part: true } : relates ? { relates: true } : {}), ...(give ? { give } : {}), set } };
  }
}

/** A web page's text without its tags, as a notice reads it. */
const plain = (html: string): string =>
  html
    .replace(/<\s*(?:br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** One rule as the setup carries it: one for each event that starts it. */
export function automationsOf(id: string, rule: JiraRule, names: JiraNames): SetupAutomation[] {
  const read = new Reader(names);
  const name = (rule.name ?? 'A rule with no name').trim().slice(0, 200) || 'A rule with no name';
  const steps = read.steps(rule.components ?? []);
  return read.starts(rule.trigger, name).map((when, i) => ({ id: i ? `${id}-${i + 1}` : id, name, ...(rule.canOtherRuleTrigger ? {} : { alone: true as const }), when, steps }));
}

/** Whether a rule's scope holds the project: the project itself, or the whole site. */
const reaches = (aris: readonly string[] | undefined, projectId: string): boolean => !aris?.length || aris.some((a) => !a.includes(':project/') || a.endsWith(`:project/${projectId}`));

const refused = (err: unknown): string =>
  err instanceof HttpError && (err.status === 401 || err.status === 403)
    ? `Jira answered ${err.status}: only a Jira administrator reads them. Give this mirror's connector the API token of one, and its next run reads them`
    : `they could not be read: ${(err instanceof HttpError ? `Jira answered ${err.status}` : (err as Error).message).slice(0, 300)}`;

type Read = (path: string) => Promise<unknown>;

/** The site's names for what a rule holds by id. */
async function namesOf(get: Read, project: { readonly id: string; readonly key: string }, statuses: readonly SetupStatus[], types: ReadonlyMap<string, string>): Promise<Omit<JiraNames, 'options'>> {
  const [priorities, links] = [list(await get('/rest/api/3/priority')).map(obj), list(obj(await get('/rest/api/3/issueLinkType'))['issueLinkTypes']).map(obj)];
  return {
    project,
    statuses: new Map(statuses.map((s) => [s.id, s.name])),
    types,
    priorities: new Map(priorities.map((p) => [String(p['id']), String(p['name'])])),
    links: new Map(links.flatMap((l) => (['outward', 'inward'] as const).map((way) => [`${way}:${String(l['id'])}`, String(l[way])] as const))),
  };
}

/** The project's automation rules that are on, each read whole. */
export async function jiraAutomations(ctx: ConnectorContext<JiraSource>, base: string, h: Record<string, string>, statuses: readonly SetupStatus[], types: ReadonlyMap<string, string>): Promise<NonNullable<TrackerSetup['automations']>> {
  const get: Read = (path) => fetchJson(ctx, `${base}${path}`, { headers: h, expected: [400, 401, 403, 404] });
  try {
    const cloud = str(obj(await get('/_edge/tenant_info'))['cloudId']);
    if (!cloud) return { list: [], unread: 'they could not be read: the site does not say its cloud id' };
    const api = `/gateway/api/automation/public/jira/${encodeURIComponent(cloud)}/rest/v1`;
    const id = str(obj(await get(`/rest/api/3/project/${encodeURIComponent(ctx.config.project)}`))['id']) ?? '';
    const found: NonNullable<Summaries['data']>[number][] = [];
    const seen = new Set<string>();
    for (let query = '?limit=100'; !seen.has(query); ) {
      seen.add(query);
      const page = (await get(`${api}/rule/summary${query}`)) as Summaries;
      found.push(...(page.data ?? []));
      const next = page.links?.next;
      if (!next) break;
      query = next.slice(Math.max(0, next.indexOf('?')));
    }
    const mine = found.filter((r) => reaches(r.ruleScopeARIs, id));
    const on = mine.filter((r) => r.state !== 'DISABLED');
    const names = on.length ? await namesOf(get, { id, key: ctx.config.project }, statuses, types) : undefined;
    const options = new Map<string, string>();
    const out: SetupAutomation[] = [];
    for (const r of on) {
      if (out.length >= SETUP_AUTOMATIONS_MAX) break;
      try {
        const rule = obj(obj(await get(`${api}/rule/${encodeURIComponent(r.uuid)}?redactSensitiveFields=true`))['rule']) as JiraRule;
        for (const o of optionIds(rule)) {
          if (options.has(o)) continue;
          // An option the site does not give by its id leaves the step that names it with no form.
          const value = await get(`/rest/api/3/customFieldOption/${o}`).then((x) => str(obj(x)['value']), (err: unknown) => (ctx.signal.aborted ? Promise.reject(err) : undefined));
          if (value) options.set(o, value);
        }
        out.push(...automationsOf(r.uuid, { ...rule, name: rule.name ?? r.name ?? '' }, { ...names!, options }));
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        out.push({ id: r.uuid, name: (r.name ?? r.uuid).slice(0, 200), when: none(refused(err)), steps: [] });
      }
    }
    const off = mine.length - on.length;
    return { list: out.slice(0, SETUP_AUTOMATIONS_MAX), ...(off ? { off } : {}), ...(out.length > SETUP_AUTOMATIONS_MAX || on.length > out.length ? { unread: `the project has ${on.length} rules, and only the first ${SETUP_AUTOMATIONS_MAX} come across` } : {}) };
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { list: [], unread: refused(err) };
  }
}
