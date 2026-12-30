/**
 * A plan said in words: one sentence for the whole plan, and the groups it
 * is read in, riskiest first. A plan whose backend said its things in plain
 * words is said by what it does to whom ("Lets reader-app read the secrets in
 * shop-vault."); any other by its counts ("Removes 1 and adds 2.").
 */
import { PLANNED_ACTS, type Planned, type PlannedAct, type PlannedItem, type PlannedThing } from './reason-parts.ts';

const num = (n: number): string => n.toLocaleString('en-US');
const listed = (parts: readonly string[]): string => (parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')}${parts.length > 2 ? ',' : ''} and ${parts.at(-1)!}`);
const sentence = (s: string): string => `${s[0]!.toUpperCase()}${s.slice(1)}.`;

/** What each act does to a thing, as a verb. */
export const PLANNED_VERB: Record<PlannedAct, string> = { remove: 'removes', replace: 'replaces', change: 'changes', add: 'adds', import: 'takes in' };

/** How many things each act touches, riskiest first, leaving out what touches none. */
export function plannedCounts(p: Planned): [PlannedAct, number][] {
  return PLANNED_ACTS.map((act): [PlannedAct, number] => [act, p.items.filter((i) => i.act === act).length]).filter(([, n]) => n > 0);
}

/** A noun counted: "1 secret", "2 secrets", "2 identities". */
export function counted(n: number, noun: string): string {
  if (n === 1) return `${num(n)} ${noun}`;
  const plural = /[^aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/.test(noun) ? `${noun}es` : `${noun}s`;
  return `${num(n)} ${plural}`;
}

/** The one value every item shares, or nothing. */
const shared = <T>(values: readonly T[]): T | undefined => (values.length && values.every((v) => v === values[0]) ? values[0] : undefined);

/** Whether the backend said its plan in plain words. */
export const plainWords = (p: Planned): boolean => p.items.some((i) => i.access || i.title || i.about);

/** The line under a thing's title: why it has no name, or its id. */
export const underTitle = (t: PlannedThing): string | undefined => t.unnamed ?? t.id;

/** The one person or thing a plan is all about: every item gives it access, or every item takes its access away. */
export function plannedWho(p: Planned): PlannedThing | undefined {
  const access = p.items.flatMap((i) => (i.access ? [i.access] : []));
  if (!access.length || access.length !== p.items.length) return undefined;
  const act = shared(p.items.map((i) => i.act));
  if (act !== 'add' && act !== 'remove') return undefined;
  // Two things may share a title: their ids tell them apart.
  return shared(access.map((a) => `${a.who.title}\n${a.who.id ?? ''}`)) === undefined ? undefined : access[0]!.who;
}

/** The most words a kind of thing is named in. */
const NOUN_WORDS = 3;
/** Whether words name a kind of thing, so a number can stand before them: "managed identity" does; "1 person gains it" and a raw type such as `role_assignment` do not. */
const isNoun = (s: string | undefined): s is string => !!s && !/[\d_.]/.test(s) && s.trim().split(/\s+/).length <= NOUN_WORDS;

/** What a count of these things calls them: the kind they share, in a person's words or else the backend's, or "access" where each is one, or "thing". */
const nounOf = (items: readonly PlannedItem[]): string => shared(items.map((i) => (isNoun(i.about) ? i.about : isNoun(i.kind) ? i.kind : i.access ? 'access' : undefined)?.toLowerCase())) ?? 'thing';

/** The plan in one sentence. A plan of one access says it whole: "Lets reader-app read the secret in app-token." */
export function plannedText(p: Planned): string {
  if (!p.items.length) return 'Changes nothing.';
  if (!plainWords(p)) return sentence(listed(plannedCounts(p).map(([act, n]) => `${PLANNED_VERB[act]} ${num(n)}`)));
  const access = p.items.filter((i) => i.access);
  // One person or thing gaining, or losing, access is the whole plan: say it as that.
  const who = plannedWho(p)?.title;
  if (who) {
    const only = access.length === 1 ? access[0] : undefined;
    if (only) {
      const a = only.access!;
      const does = `${a.can} ${a.on.title}${a.in ? ` in ${a.in}` : ''}.`;
      return only.act === 'add' ? `Lets ${who} ${does}` : `${who} can no longer ${does}`;
    }
    const on = shared(access.map((i) => i.access!.on.title));
    const about = shared(access.map((i) => i.access!.on.about?.toLowerCase()));
    const n = access.length;
    const gets = access[0]!.act === 'add';
    if (on) return `${who} ${gets ? 'gets' : 'loses'} ${counted(n, 'permission')} on ${on}.`;
    return `${who} ${gets ? 'gets' : 'loses'} access to ${counted(n, about ?? 'thing')}.`;
  }
  const things = p.items.filter((i) => !i.access);
  const of = (act: PlannedAct): PlannedItem[] => things.filter((i) => i.act === act);
  const gives = access.filter((i) => i.act === 'add').length;
  const takes = access.filter((i) => i.act === 'remove').length;
  // A number stands only before the kind of thing it counts.
  const counts = (verb: string, items: readonly PlannedItem[]): string | 0 => items.length && `${verb} ${counted(items.length, nounOf(items))}`;
  const parts = [
    counts('replaces', p.items.filter((i) => i.act === 'replace')),
    counts('removes', of('remove')),
    counts('makes', of('add')),
    gives && `gives ${counted(gives, 'access')}`,
    takes && `takes ${num(takes)} away`,
    counts('changes', p.items.filter((i) => i.act === 'change')),
    counts('takes in', of('import')),
  ].filter((x): x is string => !!x);
  return sentence(listed(parts));
}

/** The groups a plan is read in, riskiest first: a grant given or taken away is apart from a thing made or removed. */
export const PLANNED_GROUPS = ['removed', 'replaced', 'lost', 'given', 'changed', 'made', 'taken'] as const;
export type PlannedGroup = (typeof PLANNED_GROUPS)[number];

/** Which group a thing is read in. A plan without plain words has no grants, so its groups are its acts. */
export function plannedGroup(i: PlannedItem): PlannedGroup {
  if (i.act === 'replace') return 'replaced';
  if (i.act === 'change') return 'changed';
  if (i.act === 'import') return 'taken';
  if (i.access) return i.act === 'add' ? 'given' : 'lost';
  return i.act === 'add' ? 'made' : 'removed';
}

/** The plan in its groups, riskiest first, each in the order the backend named its things, leaving out what is empty. */
export function plannedGroups(p: Planned): [PlannedGroup, PlannedItem[]][] {
  return PLANNED_GROUPS.map((g): [PlannedGroup, PlannedItem[]] => [g, p.items.filter((i) => plannedGroup(i) === g)]).filter(([, l]) => l.length > 0);
}
