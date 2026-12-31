/**
 * A tracker's automation rules as rules of the mirror's kinds (VAN-3176).
 * Each rule the setup carries is written into every kind it can start on,
 * in that kind's own states and fields, its conditions as item queries
 * (`jql.ts`) and its smart values as the words a rule's text holds. A rule
 * is written whole or not at all: a step with no form here leaves it out,
 * and the mirror's report names the step. A step that reaches outside the
 * tracker is never a rule's, so the report names it for the estate to
 * build as its own listener, and the rest of the rule is still written. The
 * rules the mirror wrote are its own (`from`) and are replaced on every
 * read; one a person added stays. While the mirror is live the tracker
 * runs them, and the hub runs them from the day it cuts over.
 */
import { linkTypeOf, type SetupAutomation, type SetupStart, type SetupStep, type SetupPerson, type TrackerSetup } from '@vantage/connectors';
import { KIND_RULES_MAX, KindRuleSchema, type KindRule, type KindRuleInput, type RuleActInput, type RuleTarget } from '@vantage/model';
import { isMap, isSeq, parseDocument } from 'yaml';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { HttpError } from '../http.ts';
import type { Mapping } from '../tracking/import-map.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { allOf } from '../tracking/query.ts';
import { severalOf } from '../tracking/label-check.ts';
import { FILL, ruleProblems } from '../tracking/rules.ts';
import { jqlQuery, type JqlPlace } from './jql.ts';
import { stateIdOf } from './mirror-ids.ts';
import type { Named } from './mirror-span.ts';
import { RULE_FROM, type Workflow } from './mirror-workflow.ts';

/** One kind the mirror's tickets land in, as its workflow left it. */
export interface RuleKind {
  readonly kind: KindRow;
  readonly w: Workflow;
}

/** What every rule of the mirror is read by. */
export interface RulePlace {
  readonly project: string;
  /** The address of the mirror's own kind, which takes every type the mapping places nowhere else. */
  readonly home: string;
  readonly kinds: readonly RuleKind[];
  readonly setup: TrackerSetup;
  readonly mapping: Mapping;
  /** Each field the mapping fills as a label, by its name in lower case. */
  readonly labels: NonNullable<JqlPlace['labels']>;
  /** The people and the parents the rules' conditions name, as the hub holds them. */
  readonly named: Named;
}

/** Every JQL a tracker's rules ask, wherever in a rule it sits. */
export function jqlsOf(given: unknown): string[] {
  if (Array.isArray(given)) return given.flatMap(jqlsOf);
  if (typeof given !== 'object' || given === null) return [];
  return Object.entries(given).flatMap(([k, v]) => (k === 'jql' && typeof v === 'string' ? [v] : jqlsOf(v)));
}

/** A step of a rule the hub has no form for, said as what the rule does: "sends the issue to…". */
class NoForm extends Error {}
const noForm = (words: string): never => {
  throw new NoForm(words);
};

/** The rule never holds for this kind's items, so it is another kind's. */
class NotHere extends Error {}

const quote = (t: string): string => `"${t.length > 120 ? `${t.slice(0, 119)}…` : t}"`;

/** A Jira field that is no label here, by its name in lower case, as a rule's `changed` names it. */
const OWN_FIELDS: Readonly<Record<string, string>> = { summary: 'title', description: 'body', assignee: 'owner' };
/** What a smart value names on an issue, as the word a rule's text holds. */
const WORDS: Readonly<Record<string, string>> = { summary: 'title', key: 'key', url: 'url', tourl: 'url', status: 'state', assignee: 'owner', reporter: 'asker', 'parent.key': 'parent' };

/** Writes one rule for one kind. */
class Writer {
  /** What the rule does past the tracker, each once. */
  readonly outside = new Set<string>();
  private readonly byName: Map<string, string>;

  constructor(private readonly at: RulePlace, private readonly here: RuleKind) {
    this.byName = new Map(at.setup.statuses.map((s) => [s.name.toLowerCase(), s.id]));
  }

  /** A status by its name, as this kind's state, or as every state the mirror's kinds give it. */
  private states(name: string, own: boolean): string[] {
    const id = this.byName.get(name.toLowerCase());
    if (id === undefined) return noForm(`names the status ${quote(name)}, which the project does not have`);
    return [...new Set((own ? [this.here] : this.at.kinds).flatMap((k) => k.w.stateOf.get(id) ?? []))];
  }

  private typesOf(k: RuleKind): Set<string> {
    const types = new Set(this.at.setup.statuses.flatMap((s) => s.types));
    return new Set([...types].filter((t) => (this.at.mapping.kinds[t] ?? this.at.home) === k.kind.address).map((t) => t.toLowerCase()));
  }

  /** What a rule asks of an issue, as a query: undefined when it always holds, false when it never does. */
  private asks(jql: string, own: boolean): string | undefined | false {
    const kinds = own ? [this.here] : this.at.kinds;
    const states = new Map<string, string>();
    const categories = new Map<string, string[]>();
    for (const s of this.at.setup.statuses) {
      const ids = [...new Set(kinds.flatMap((k) => k.w.stateOf.get(s.id) ?? []))];
      if (!ids.length) continue;
      states.set(s.name.toLowerCase(), ids.join(','));
      categories.set(s.class, [...new Set([...(categories.get(s.class) ?? []), ...ids])]);
    }
    const q = jqlQuery(jql, { project: this.at.project, states, categories, people: { ...this.at.named.people, ...this.at.mapping.people }, parents: this.at.named.parents, labels: this.at.labels, live: true, ...(own && this.at.mapping.type === 'Issue Type' ? { types: this.typesOf(this.here) } : {}) });
    if ('problem' in q) return q.never ? false : noForm(`asks ${quote(jql)}: ${q.problem}`);
    // A rule that reads part of what its condition names acts on the wrong items.
    if (q.partly) return noForm(`asks ${quote(jql)}, which reads without ${q.partly.join(' and ')}`);
    return q.query || undefined;
  }

  /** A tracker's text with its smart values as a rule's words, and its own markup taken out. */
  private text(given: string, away: boolean): string {
    const bare = given
      .replace(/\{(?:color|code|quote|panel|noformat)(?:[:=][^{}]*)?\}/gi, '')
      .replace(/\[~(?:accountid:)?([^\]]+)\]/g, (_all, id: string) => this.at.mapping.people[id] ?? noForm('names a person the mirror does not map in its text'))
      .replace(/\[([^\]|]+)\|(https?:[^\]]+)\]/g, '[$1]($2)');
    // A word in single braces is the tracker's text, never one of a rule's own.
    const parts = bare.split(/(\{\{.*?\}\})/s);
    return parts
      .map((p) => (p.startsWith('{{') ? this.smart(p.slice(2, -2).trim(), away) : p.replace(FILL, (m) => `( ${m.slice(1, -1)} )`)))
      .join('')
      .trim();
  }

  private smart(path: string, away: boolean): string {
    const lost = (): never => noForm(`reads {{${path}}} in its text`);
    const day = /^now(?:\.(plus|minus)Days\((\d{1,4})\))?(?:\.(?:jiraDate|fullDate|longDate|mediumDate|shortDate|format\("yyyy-MM-dd"\)))?$/i.exec(path);
    if (day) return day[2] ? `{today${day[1]!.toLowerCase() === 'plus' ? '+' : '-'}${day[2]}}` : '{today}';
    if (/^initiator(?:\.displayName)?$/i.test(path)) return '{actor}';
    const m = /^(?:(triggerIssue|issue)\.)?(.+)$/i.exec(path)!;
    if (away && m[1]?.toLowerCase() !== 'triggerissue') return noForm(`reads {{${path}}} from an issue other than the one that set it off`);
    const rest = m[2]!.replace(/^fields\./i, '');
    const own = WORDS[rest.toLowerCase().replace(/\.(?:name|displayname)$/, '')];
    if (own) return `{${own}}`;
    const field = /^([^.()]+?)(?:\.(plus|minus)Days\((\d{1,4})\))?(?:\.(?:name|value|jiraDate|fullDate|longDate|mediumDate|shortDate|format\("yyyy-MM-dd"\)))?$/i.exec(rest);
    const label = field ? this.at.labels.get(this.fieldName(field[1]!)) : undefined;
    return label ? `{${label.label}${field![3] ? `${field![2]!.toLowerCase() === 'plus' ? '+' : '-'}${field![3]}` : ''}}` : lost();
  }

  /** A field by the name the mapping knows it under: a smart value names a few by Jira's id. */
  private readonly fieldName = (name: string): string => ({ duedate: 'due date', issuetype: 'issue type' })[name.toLowerCase()] ?? name.toLowerCase();

  private labels(set: readonly { readonly field: string; readonly value: string | null }[], away: boolean, def: KindRow['definition']): Record<string, string | null> {
    return Object.fromEntries(
      set.map(({ field, value }) => {
        const l = this.at.labels.get(this.fieldName(field));
        const own = def.labels.find((x) => x.name === l?.label);
        if (!l || !own) return noForm(`sets ${field}, which the mirror does not map`);
        if (value === null) return [l.label, null];
        if (value.includes('{{')) return [l.label, this.text(value, away)];
        const to = l.values ? (l.values[value] ?? noForm(`sets ${field} to ${quote(value)}, which the mapping gives no value here`)) : this.text(value, away);
        // A mirror's choices grow with the tickets it reads, so a later run may know the value.
        if (own.type === 'choice' && (own.several ? severalOf(to) : [to]).some((v) => !own.choices?.includes(v))) return noForm(`sets ${field} to ${quote(value)}, which no ticket read here has yet`);
        return [l.label, to];
      }),
    );
  }

  /** Whom a rule names, as an act does; undefined for an account the mirror maps to nobody. */
  private who(w: SetupPerson): string | undefined {
    if (w === 'reporter') return 'asker';
    if (w === 'assignee') return 'owner';
    if (w === 'nobody') return 'none';
    if (w === 'actor') return w;
    const people = this.at.mapping.people;
    return people[w.id] ?? Object.values(people).find((e) => e?.toLowerCase() === w.id.toLowerCase()) ?? undefined;
  }

  private file(f: Extract<SetupStep, { file: unknown }>['file'], away: boolean): RuleActInput {
    const address = f.type === undefined ? this.here.kind.address : (this.at.mapping.kinds[f.type] ?? this.at.home);
    const into = this.at.kinds.find((k) => k.kind.address === address) ?? noForm(`makes a ${f.type}, which lands outside the mirror's space`);
    const title = f.set.find((s) => s.field === 'Summary')?.value;
    if (!title) return noForm('makes an issue with no title of its own');
    const body = f.set.find((s) => s.field === 'Description')?.value;
    const type = this.at.labels.get('issue type')?.label;
    const typed = f.type !== undefined && into.kind.definition.labels.some((l) => l.name === type) ? [{ field: 'Issue Type', value: f.type }] : [];
    const set = this.labels([...f.set.filter((s) => s.field !== 'Summary' && s.field !== 'Description' && s.value !== null), ...typed], away, into.kind.definition) as Record<string, string>;
    const owner = f.give === undefined ? undefined : (this.who(f.give) ?? noForm('gives the issue it makes to someone the mirror does not map'));
    return { file: { title: this.text(title, away).slice(0, 300), ...(address === this.here.kind.address ? {} : { kind: address }), ...(body ? { body: this.text(body, away) } : {}), ...(Object.keys(set).length ? { set } : {}), ...(owner ? { owner } : {}), ...(f.part ? { link: 'parts' as const } : f.relates ? { link: 'relates' as const } : {}) } };
  }

  /** A rule's steps as acts, in order. `away` is whether they land on another issue than the one that set the rule off. */
  acts(steps: readonly SetupStep[], away: boolean): RuleActInput[] {
    return steps.flatMap((s): RuleActInput[] => {
      if ('none' in s) return noForm(s.none);
      if ('outside' in s) {
        this.outside.add(s.outside);
        return [];
      }
      if ('note' in s) return [{ note: this.text(s.note, away) }];
      if ('move' in s) {
        const to = this.states(s.move, !away);
        if (to.length !== 1) return noForm(`moves an issue to ${quote(s.move)}, which ${to.length ? "is a state of another name in each of the mirror's kinds" : 'this kind does not have'}`);
        return [{ move: to[0]! }];
      }
      if ('give' in s) return [{ owner: this.who(s.give) ?? noForm('gives the issue to someone the mirror does not map') }];
      if ('set' in s) {
        const title = s.set.find((x) => x.field === 'Summary');
        if (s.set.some((x) => x.field === 'Description')) return noForm("writes the issue's description");
        if (title && !title.value) return noForm('takes away the title');
        const rest = s.set.filter((x) => x !== title);
        return [...(title ? [{ title: this.text(title.value!, away).slice(0, 300) }] : []), ...(rest.length ? [{ set: this.labels(rest, away, (away ? this.at.kinds[0]! : this.here).kind.definition) }] : [])];
      }
      if ('file' in s) return [this.file(s.file, away)];
      if ('tell' in s) {
        const who = s.tell.who.map((w) => this.who(w));
        if (who.some((w) => w === undefined)) {
          this.outside.add('sends an email to someone who is not in this hub');
          return [];
        }
        return [{ tell: { who: who as string[], say: this.text(s.tell.say, away) } }];
      }
      if ('ask' in s) return this.asked(s, away);
      return this.each(s, away);
    });
  }

  private asked(s: Extract<SetupStep, { ask: unknown }>, away: boolean): RuleActInput[] {
    const holds = s.ask.jql === undefined ? undefined : this.asks(s.ask.jql, !away);
    const other = this.acts(s.else ?? [], away);
    if (holds === false) return other;
    const parts = s.ask.parts === undefined ? undefined : (this.asks(s.ask.parts, false) ?? '');
    if (parts === false) return other;
    if (parts === '') return noForm('asks only whether an issue has parts');
    const then = this.acts(s.then, away);
    if (holds === undefined && parts === undefined) return then;
    if (!then.length && !other.length) return [];
    if (!then.length) return noForm('does something only where what it asks does not hold');
    return [{ ...(holds === undefined ? {} : { if: holds }), ...(parts === undefined ? {} : { parts }), do: then, ...(other.length ? { else: other } : {}) }];
  }

  private each(s: Extract<SetupStep, { each: unknown }>, away: boolean): RuleActInput[] {
    if (s.each === 'item') return this.acts(s.then, away);
    const find = s.find === undefined ? undefined : this.asks(s.find, false);
    if (find === false) return [];
    const targets = s.each === 'links' ? this.linked(s.links ?? []) : [s.each];
    const steps = this.acts(s.then, true);
    if (!steps.length) return [];
    return targets.map((on): RuleActInput => (steps.length === 1 && steps[0]!.on === undefined ? { ...steps[0]!, on, ...(find || steps[0]!.if ? { if: allOf(find, steps[0]!.if) } : {}) } : { on, ...(find ? { if: find } : {}), do: steps }));
  }

  /** The items an issue's links reach, as an act names them. */
  private linked(words: readonly string[]): RuleTarget[] {
    if (!words.length) return noForm('works on every issue linked in any way');
    return [
      ...new Set(
        words.map((w): RuleTarget => {
          const t = linkTypeOf(w);
          return t === 'relates' ? 'relates' : t === 'depends-on' ? 'waited-on' : t === 'required-for' ? 'waits' : noForm(`works on issues linked by ${quote(w)}`);
        }),
      ),
    ];
  }

  when(s: SetupStart): KindRuleInput['when'] {
    if ('none' in s) return noForm(s.none);
    if ('press' in s) return { press: s.press };
    if ('at' in s) {
      if (s.find === undefined) {
        // It runs on no item, so one kind holds it.
        if (this.here !== this.at.kinds[0]) throw new NotHere();
        return { at: s.at };
      }
      const find = this.asks(s.find, true);
      if (find === false) throw new NotHere();
      return { at: s.at, find: find ?? noForm('runs on every issue the project has') };
    }
    if (s.on === 'moved') {
      const side = (names: readonly string[] | undefined): string[] | undefined => {
        if (!names?.length) return undefined;
        const ids = [...new Set(names.flatMap((n) => this.states(n, true)))];
        if (!ids.length) throw new NotHere();
        return ids;
      };
      const [from, to] = [side(s.from), side(s.to)];
      return { on: 'moved', ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
    if (s.on === 'changed') return { on: 'changed', ...(s.fields ? { fields: s.fields.map((f) => OWN_FIELDS[f.toLowerCase()] ?? this.at.labels.get(this.fieldName(f))?.label ?? noForm(`starts when ${f} changes, which the mirror does not map`)) } : {}) };
    return { on: s.on };
  }
}

/** One rule as this kind keeps it, or why it has no form there; undefined when it never starts on this kind's items, or all it does is outside. */
function ruleFor(a: SetupAutomation, id: string, at: RulePlace, here: RuleKind, outside: Set<string>): KindRule | { readonly why: string } | undefined {
  const w = new Writer(at, here);
  try {
    const when = w.when(a.when);
    let acts = w.acts(a.steps, false);
    for (const o of w.outside) outside.add(o);
    // What the whole rule asks first is what must hold for it to run, never a step.
    let must: Pick<RuleActInput, 'if' | 'parts'> = {};
    const item = !('at' in when) || when.find !== undefined;
    while (item && acts.length === 1 && acts[0]!.do && !acts[0]!.on && !acts[0]!.else && !(must.parts && acts[0]!.parts)) {
      const one: RuleActInput = acts[0]!;
      const both = allOf(must.if, one.if);
      must = { ...(both ? { if: both } : {}), ...((must.parts ?? one.parts) ? { parts: must.parts ?? one.parts } : {}) };
      acts = one.do!;
    }
    if (!acts.length) return undefined;
    const rule = KindRuleSchema.safeParse({ id, name: a.name, ...(a.alone ? { alone: true } : {}), when, ...must, do: acts, from: `${RULE_FROM}${a.id}` } satisfies KindRuleInput);
    if (!rule.success) return { why: `does not fit a rule here: ${rule.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 400)}` };
    const states = here.w.states.map((s) => ({ ...here.kind.definition.states[0]!, ...s }));
    const wrong = ruleProblems({ states, labels: here.kind.definition.labels, rules: [rule.data] });
    return wrong.length ? { why: `does not fit a rule here: ${wrong.map((x) => x.slice(x.indexOf('): ') + 3)).join('; ').slice(0, 400)}` } : rule.data;
  } catch (err) {
    if (err instanceof NotHere) return undefined;
    if (err instanceof NoForm) return { why: err.message };
    throw err;
  }
}

/** What became of one of the tracker's rules, for the move report. */
export interface RuleOutcome {
  /** The rule's id there, with a number after it for each more start it has. */
  readonly id: string;
  /** The kinds that hold it. */
  readonly on: Set<string>;
  /** Whether a kind it starts on did not take it: a step has no form here, or the save was refused. */
  lost: boolean;
  /** Whether it does something outside the tracker, which the estate builds. */
  readonly outside: boolean;
  /** What did not come across, each in a few words. */
  readonly notes: string[];
}

/** Every rule the setup carries, for each kind it can start on, and a line for each thing about them that did not come across. */
export function kindRules(at: RulePlace): { readonly rules: ReadonlyMap<string, readonly KindRule[]>; readonly lines: readonly string[]; readonly became: readonly RuleOutcome[] } {
  const lines: string[] = [];
  const became: RuleOutcome[] = [];
  const got = at.setup.automations;
  const rules = new Map<string, KindRule[]>(at.kinds.map((k) => [k.kind.address, []]));
  if (!got) return { rules, lines, became };
  if (got.unread) lines.push(`automation rules: ${got.unread}`);
  if (got.off) lines.push(`automation rules: ${got.off} that ${got.off === 1 ? 'is' : 'are'} off in the tracker ${got.off === 1 ? 'does' : 'do'} not come across`);
  const taken = new Set(at.kinds.flatMap((k) => (k.kind.definition.rules ?? []).filter((r) => !r.from?.startsWith(RULE_FROM)).map((r) => r.id)));
  for (const a of got.list) {
    let id = stateIdOf(a.name);
    for (let n = 2; taken.has(id); n++) id = `${stateIdOf(a.name)}-${n}`;
    taken.add(id);
    const outside = new Set<string>();
    const each = at.kinds.map((k) => ({ address: k.kind.address, r: ruleFor(a, id, at, k, outside) }));
    const lost = each.flatMap((x) => (x.r && 'why' in x.r ? [{ address: x.address, why: x.r.why }] : []));
    for (const { address, r } of each) if (r && !('why' in r)) rules.get(address)!.push(r);
    const on = new Set(each.flatMap((x) => (x.r && !('why' in x.r) ? [x.address] : [])));
    const written = on.size > 0;
    const notes: string[] = [];
    const reasons = new Set(lost.map((l) => l.why));
    if (lost.length && !written && reasons.size === 1) notes.push(`not written, as one of its steps has no form here: it ${lost[0]!.why}`);
    else for (const l of lost) notes.push(`not written on ${l.address}, as one of its steps has no form here: it ${l.why}`);
    for (const o of outside) notes.push(`it ${o}, which no rule here does; the estate builds that part as its own listener (guide#events-on-the-broker)${written ? ', and the rest of the rule is written' : ''}`);
    if (!written && !lost.length && !outside.size) notes.push(`not written, as nothing it does lands on what the mirror holds`);
    lines.push(...notes.map((n) => `rule ${quote(a.name)}: ${n}`));
    became.push({ id: a.id, on, lost: lost.length > 0, outside: outside.size > 0, notes });
  }
  for (const [address, held] of rules) {
    const own = (at.kinds.find((k) => k.kind.address === address)!.kind.definition.rules ?? []).filter((r) => !r.from?.startsWith(RULE_FROM)).length;
    const over = held.length + own - KIND_RULES_MAX;
    if (over <= 0) continue;
    const cut = held.splice(held.length - over);
    lines.push(`automation rules: ${over} not written on ${address}, as a kind keeps at most ${KIND_RULES_MAX}: ${cut.map((r) => r.name).join(', ')}`);
    missed(became, address, cut, `not written on ${address}, as a kind keeps at most ${KIND_RULES_MAX}`);
  }
  return { rules, lines, became };
}

/** Marks rules a kind did not take after all. */
function missed(became: readonly RuleOutcome[], address: string, rules: readonly KindRule[], why: string): void {
  const ids = new Set(rules.map((r) => r.from?.slice(RULE_FROM.length)));
  for (const b of became) {
    if (!ids.has(b.id) || !b.on.delete(address)) continue;
    b.lost = true;
    b.notes.push(why);
  }
}

/** Which of a kind's rules a writer keeps as its own: those whose `from` starts so, before every other rule or after them. */
export interface OwnRules {
  readonly from: string;
  readonly first?: boolean;
  readonly message: string;
}

/** Writes a kind's rules from its tracker into its own document, in place of those the same writer wrote before; one that changes nothing writes nothing. */
export async function keepRules(ctx: AppContext, p: Principal, kind: KindRow, made: readonly KindRule[], own: OwnRules): Promise<boolean> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  const seq = block.get('rules');
  const mine = (r: unknown): boolean => isMap(r) && String(r.get('from') ?? '').startsWith(own.from);
  const items = isSeq(seq) ? seq.items : [];
  const before = items.filter(mine).map((r) => KindRuleSchema.safeParse(isMap(r) ? r.toJSON() : r).data);
  if (JSON.stringify(before) === JSON.stringify(made)) return false;
  const [rest, wrote] = [items.filter((r) => !mine(r)), made.map((r) => text.createNode(r))];
  const next = own.first ? [...wrote, ...rest] : [...rest, ...wrote];
  if (next.length) block.set('rules', Object.assign(text.createNode([]), { items: next }));
  else block.delete('rules');
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    documentId: doc.id,
    yaml: text.toString(),
    expectedVersionId: head.id,
    message: own.message,
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, `kind ${kind.address} changed while the mirror wrote its rules; the next run writes them again`);
  return true;
}

/** Writes the tracker's rules into the mirror's kinds, and answers what did not come across. Rules that could not be read leave the ones written before. */
export async function mirrorRules(ctx: AppContext, p: Principal, at: RulePlace): Promise<{ readonly written: number; readonly lines: readonly string[]; readonly became?: readonly RuleOutcome[] }> {
  const got = at.setup.automations;
  if (!got) return { written: 0, lines: [] };
  const { rules, lines, became } = kindRules(at);
  if (got.unread && !got.list.length) return { written: 0, lines };
  const said = [...lines];
  let written = 0;
  for (const { kind } of at.kinds) {
    const made = rules.get(kind.address)!;
    try {
      await keepRules(ctx, p, kind, made, { from: RULE_FROM, message: `the tracker's automation rules: ${made.length}` });
      written += made.length;
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      said.push(`automation rules of ${kind.address}: not written: ${err.message}`);
      missed(became, kind.address, made, `not written on ${kind.address}: ${err.message}`);
    }
  }
  return { written, lines: said, became };
}
