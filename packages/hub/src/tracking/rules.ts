/**
 * A kind's rules (VAN-3176) as the hub holds them: laid over its base's,
 * checked when the kind is saved, the names each one relies on, and each
 * one in words. A rule is data in the kind's file; `rule-run.ts` runs it.
 */
import { everyAct, RULE_RELS, RULE_TARGETS, STATE_CLASSES, type KindRule, type RuleAct, type RuleTarget } from '@vantage/model';
import { cronWhen } from '../guide/cron-words.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';
import { cronProblem } from '../worker/cron.ts';
import { queryNames } from '../setup/query-names.ts';
import type { KindDef } from './kinds.ts';
import { parseQuery } from './query.ts';

/** What the id of a rule's own act starts with on an item's history: `rule:<kind id>/<rule id>`. */
export const RULE_ACTOR = 'rule:';
/** What an act's surface starts with when a rule made it: `app:rule:<run>`. */
export const RULE_SURFACE = 'app:rule:';

export const ruleActor = (kindId: string, ruleId: string): string => `${RULE_ACTOR}${kindId}/${ruleId}`;

/** The name of each rule among these actor ids, as a history names who acted; a rule its kind no longer has keeps a plain word. */
export async function ruleLabels(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((id) => id.startsWith(RULE_ACTOR)))].map((id) => ({ id, kind: id.slice(RULE_ACTOR.length, id.indexOf('/')), rule: id.slice(id.indexOf('/') + 1) }));
  if (!want.length) return new Map();
  const kinds = new Map((await db.query<{ id: string; name: string; rules: KindRule[] | null }>("select id, name, definition -> 'rules' as rules from item_kinds where id = any($1::text[])", [[...new Set(want.map((w) => w.kind))]])).map((k) => [k.id, k]));
  return new Map(want.map((w) => [w.id, kinds.get(w.kind)?.rules?.find((r) => r.id === w.rule)?.name ?? `A rule${kinds.has(w.kind) ? ` of ${kinds.get(w.kind)!.name}` : ''} that is gone`]));
}

/** A kind's rules laid over its base's: one it names again by id takes the base's place. */
export function layRules(base: readonly KindRule[] | undefined, own: readonly KindRule[] | undefined): KindRule[] {
  return [...(base ?? []).filter((b) => !own?.some((r) => r.id === b.id)), ...(own ?? [])];
}

/** The fields a changed event may name that are no label. */
const OWN_FIELDS = ['title', 'body', 'owner', 'tags'] as const;
/** The words a text may hold in braces beside the item's labels. */
const FILL_WORDS = ['title', 'key', 'state', 'url', 'owner', 'asker', 'actor', 'parent', 'today'] as const;
/** A word in braces, with days added to or taken from a date: `{title}`, `{today+3}`. */
export const FILL = /\{([a-z][a-z0-9_]*)([+-]\d{1,4})?\}/g;

/** Every text an act writes. */
function textsOf(a: RuleAct): string[] {
  const values = (set: Readonly<Record<string, string | number | null>> | undefined): string[] => Object.values(set ?? {}).filter((v): v is string => typeof v === 'string');
  return [a.note, a.title, a.tell?.say, a.file?.title, a.file?.body, ...values(a.set), ...values(a.file?.set)].filter((x): x is string => x !== undefined);
}

/** The states and labels a rule relies on: its own kind's, and those it names on other items, whose kind may be another. */
export interface RuleNames {
  readonly own: { readonly states: ReadonlySet<string>; readonly labels: ReadonlySet<string> };
  readonly others: { readonly states: ReadonlySet<string>; readonly labels: ReadonlySet<string> };
  /** What it files into a kind it names: the kind as written, and the labels it sets there. */
  readonly files: readonly { readonly kind: string; readonly labels: readonly string[] }[];
}

export function ruleNames(r: KindRule): RuleNames {
  const own = { states: new Set<string>(), labels: new Set<string>() };
  const others = { states: new Set<string>(), labels: new Set<string>() };
  const files: { kind: string; labels: string[] }[] = [];
  const read = (q: string | undefined, into: typeof own): void => {
    if (q === undefined) return;
    const n = queryNames(q);
    for (const s of n.states) into.states.add(s);
    for (const l of n.labels) into.labels.add(l);
  };
  if ('on' in r.when) {
    if (r.when.on === 'moved') for (const s of [...(r.when.from ?? []), ...(r.when.to ?? [])]) own.states.add(s);
    if (r.when.on === 'changed') for (const f of r.when.fields ?? []) if (!(OWN_FIELDS as readonly string[]).includes(f)) own.labels.add(f);
  }
  if ('at' in r.when) read(r.when.find, own);
  read(r.if, own);
  read(r.parts, others);
  for (const { act: a, itself } of everyAct(r.do)) {
    const at = itself ? own : others;
    read(a.if, at);
    read(a.parts, others);
    if (a.move) at.states.add(a.move);
    for (const l of Object.keys(a.set ?? {})) at.labels.add(l);
    for (const t of textsOf(a)) for (const m of t.matchAll(FILL)) if (!(FILL_WORDS as readonly string[]).includes(m[1]!)) own.labels.add(m[1]!);
    if (a.file?.kind) files.push({ kind: a.file.kind, labels: Object.keys(a.file.set ?? {}) });
    else for (const l of Object.keys(a.file?.set ?? {})) own.labels.add(l);
  }
  return { own, others, files };
}

/** Why a query of a rule does not read, or undefined. */
function queryProblem(q: string | undefined): string | undefined {
  if (q === undefined) return undefined;
  try {
    if (parseQuery(q).change.length) return 'it holds a change after |, and a rule\'s acts are under do';
  } catch (err) {
    return (err as Error).message;
  }
  return undefined;
}

/**
 * What is wrong with a kind's rules against its own states and labels,
 * each as a line that names its rule: what a save of the kind refuses.
 */
export function ruleProblems(def: Pick<KindDef, 'states' | 'labels' | 'rules'>): string[] {
  const states = new Set(def.states.map((s) => s.id));
  const labels = new Set(def.labels.map((l) => l.name));
  const out: string[] = [];
  for (const r of def.rules ?? []) {
    const say = (why: string): void => void out.push(`rule ${r.id} (${r.name}): ${why}`);
    const timed = 'at' in r.when ? r.when : undefined;
    const bad = timed ? cronProblem(timed.at) : undefined;
    if (bad) say(`its time "${timed!.at}" does not read: ${bad}`);
    if (timed?.find && queryNames(timed.find).kinds.size) say('find reads the items of its own kind, so it names no kind:');
    for (const q of [timed?.find, r.if, r.parts, ...[...everyAct(r.do)].flatMap(({ act }) => [act.if, act.parts])]) {
      const why = queryProblem(q);
      if (why) say(`its query "${q}" does not read: ${why}`);
    }
    const names = ruleNames(r);
    const noState = [...names.own.states].filter((s) => !states.has(s) && !(STATE_CLASSES as readonly string[]).includes(s));
    if (noState.length) say(`it names state ${noState.join(', ')}, which this kind does not have; its states: ${[...states].join(', ')}`);
    const noLabel = [...names.own.labels].filter((l) => !labels.has(l));
    if (noLabel.length) say(`it names field ${noLabel.join(', ')}, which this kind does not have; its fields: ${[...labels].join(', ')}. A text may also hold ${FILL_WORDS.map((w) => `{${w}}`).join(', ')}`);
    // A run on no item has nothing to change: it files an item, or tells people it can name.
    if (timed && !timed.find) {
      if (r.if || r.parts) say('it runs on a time with no find, so there is no item for if or parts to read');
      for (const a of r.do) {
        if ((!a.file && !a.tell) || a.on || a.if || a.parts || a.do || a.file?.link) say('it runs on a time with no find, so there is no item: each act files a new item with no link, or tells people');
        const lost = [...(a.tell?.who ?? []), ...(a.file?.owner ? [a.file.owner] : [])].filter((w) => ['owner', 'asker', 'holders', 'watchers', 'actor'].includes(w));
        if (lost.length) say(`it runs on no item, so there is no ${lost.join(' or ')} to name`);
      }
    }
  }
  return out;
}

/** The kind a rule files into, as a rule of the kind at `address` names it: a slug is one of the same space. */
export const filedKind = (address: string, named: string): string => (named.includes('/') ? named.toLowerCase() : `${address.slice(0, address.indexOf('/'))}/${named.toLowerCase()}`);

/**
 * Queues a pass over the item events for the organization once this
 * transaction commits, when the item's kind has a rule that may run. Call
 * inside the transaction that appends the event.
 */
export async function queueRules(tx: Db, orgId: string, kindId: string): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'rules', '{}'::jsonb, now(), 3, $3 where exists (select 1 from kind_rules where kind_id = $4 and starts = 'event' and stopped_at is null)
     on conflict do nothing returning id`,
    [randomId(), orgId, rulesKey(orgId), kindId],
  );
  if (rows.length) await wakeWorkers(tx);
}

/** The key one organization's pass over the events holds: one waits at a time, and no two run at once. */
export const rulesKey = (orgId: string): string => `rules:${orgId}`;

const TARGET_WORDS: Readonly<Record<RuleTarget, string>> = { item: 'it', parent: 'its parent', parts: 'each of its parts', siblings: 'each other part of its parent', waits: 'each item that waits on it', 'waited-on': 'each item it waits on', relates: 'each item it relates to' };
if (Object.keys(TARGET_WORDS).length !== RULE_TARGETS.length) throw new Error('a rule target has no words');

/** How an item hangs on another, and whom a rule names, in words. */
const REL_WORDS: Readonly<Record<'parts' | (typeof RULE_RELS)[number], string>> = { parts: 'as a part of', 'part-of': 'as a part of', 'waits-on': 'that waits on', relates: 'related to', duplicates: 'as a duplicate of', 'came-from': 'that came from' };
const WHO_WORDS: Readonly<Record<string, string>> = { owner: 'its owner', asker: 'whoever asked for it', holders: 'whoever works on it', watchers: 'its watchers', actor: 'whoever set it off', leads: "the space's leads" };

const cut = (t: string, max = 80): string => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const join = (xs: readonly string[], word = 'or'): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`);

/** What starts a rule, in words. */
function whenWords(r: KindRule, state: (id: string) => string): string {
  const w = r.when;
  if ('press' in w) return `When someone presses "${w.press}"`;
  if ('at' in w) {
    const says = cronWhen(w.at);
    return `${says === 'On a schedule' ? `On the schedule ${w.at}` : says}${w.find ? `, for each item that matches "${w.find}"` : ''}`;
  }
  if (w.on === 'created') return 'When an item is made';
  const by = 'by' in w && w.by ? (w.by === 'team' ? 'someone on the team' : 'someone who asked for it') : undefined;
  if (w.on === 'noted') return `When ${by ?? 'someone'} writes a note`;
  if (w.on === 'linked') return `When it is linked${w.rel ? ` by ${join(w.rel)}` : ''}`;
  if (w.on === 'changed') return w.fields ? `When its ${join(w.fields)} changes` : 'When any field changes';
  return `When ${by ? `${by} moves it` : 'it moves'}${w.from ? ` from ${join(w.from.map(state))}` : ''}${w.to ? ` to ${join(w.to.map(state))}` : ''}`;
}

/** One act in words. */
function actWords(a: RuleAct, state: (id: string) => string): string {
  const it = TARGET_WORDS[a.on ?? 'item'];
  const only = [...(a.if ? [`it matches "${a.if}"`] : []), ...(a.parts ? [`every part matches "${a.parts}"`] : [])];
  const tail = only.length ? ` when ${only.join(' and ')}` : '';
  if (a.do) {
    const each = (acts: readonly RuleAct[]): string => acts.map((x) => actWords(x, state)).join(', then ');
    return `on ${it}${tail}: ${each(a.do)}${a.else ? `; else ${each(a.else)}` : ''}`;
  }
  const act = a.move
    ? `move ${it} to ${state(a.move)}`
    : a.set
      ? `set ${Object.entries(a.set).map(([k, v]) => (v === null ? `${k} to nothing` : `${k} to ${cut(String(v), 40)}`)).join(' and ')} on ${it}`
      : a.title
        ? `retitle ${it} "${cut(a.title, 60)}"`
        : a.tag
          ? `tag ${it} ${a.tag}`
          : a.owner
            ? `give ${it} to ${a.owner === 'none' ? 'nobody' : (WHO_WORDS[a.owner] ?? a.owner)}`
            : a.link
              ? `link ${it} ${REL_WORDS[a.link.rel]} ${a.link.to === 'parent' ? 'its parent' : a.link.to}`
              : a.file
                ? `file "${cut(a.file.title, 60)}"${a.file.link ? ` ${REL_WORDS[a.file.link]} ${it}` : ''}`
                : a.tell
                  ? `tell ${join(a.tell.who.map((w) => WHO_WORDS[w] ?? w), 'and')} "${cut(a.tell.say, 60)}"`
                  : `write "${cut(a.note ?? '', 60)}" on ${it}`;
  return `${act}${tail}`;
}

/** A rule in one sentence, for a person: what starts it, what must hold, and what it does. */
export function ruleSentence(r: KindRule, def: Pick<KindDef, 'states'>): string {
  const state = (id: string): string => def.states.find((s) => s.id === id)?.text ?? id;
  const must = [...(r.if ? [`it matches "${r.if}"`] : []), ...(r.parts ? [`every part matches "${r.parts}"`] : [])];
  return `${whenWords(r, state)}${must.length ? `, and ${must.join(' and ')}` : ''}: ${r.do.map((a) => actWords(a, state)).join('; then ')}.`;
}
