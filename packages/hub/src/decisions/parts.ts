/**
 * The two parts of a record (VAN-0015). Its Decision holds only what its
 * person decided, and it alone binds. Its Design is what the writing agent
 * worked out: advice any agent betters, with a reason and no ruling.
 *
 * The hub cannot read meaning, so it holds an agent's write to what it can
 * check. A Decision a person wrote with their own hand is their words. One
 * an agent wrote and brings into force carries the words of its person
 * (`said`), and every figure it states is in those words. A position
 * line states no figure its Decision does not. A Design nobody has run is
 * unproven, and an agent accepts no record that builds on it.
 */
import type { Db } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { CITATION_TOKEN } from './citations.ts';
import type { Tell } from '../tracking/shaken.ts';
import { placedByIds, placedByRef, refOf, type PlacedRow, type RegistryRow } from './repo.ts';

const GUIDE = '(guide#a-records-two-parts)';

/** Number words a Decision may state a figure in, as the digits they mean. */
const STATED: Readonly<Record<string, string>> = {
  two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90',
  hundred: '100', thousand: '1000', million: '1000000', dozen: '12',
};

/** Words that back a figure but are too common to count as one where a Decision uses them. */
const BACKING: Readonly<Record<string, string>> = { ...STATED, zero: '0', one: '1', a: '1', an: '1' };

/** Digits that name a thing, never a quantity: a record or an item, a day, a list marker, a point of a record, a link. */
const NAMES = [CITATION_TOKEN, /\b[A-Z][A-Z0-9]{1,11}-\d+\b/g, /\b\d{4}-\d{2}-\d{2}\b/g, /^[\s#>*-]*\d+[.)]\s/gm, /\bpoints?\s+\d+(?:(?:\s*,|\s+and|\s+or|\s+to)?\s*\d+)*/gi, /https?:\/\/\S+/g];

/** A number standing alone; one inside a name (`p95`, `v2`, `amd64`) is part of the name. */
const NUMBER = /(?<![A-Za-z0-9_.#/-])\d[\d,]*(?:\.\d+)?/g;

function figures(text: string, words: Readonly<Record<string, string>>): Set<string> {
  let prose = text;
  for (const name of NAMES) prose = prose.replace(name, ' ');
  const out = new Set<string>();
  for (const m of prose.matchAll(NUMBER)) {
    const n = m[0].replace(/,/g, '');
    out.add(n.includes('.') ? n : n.replace(/^0+(?=\d)/, ''));
  }
  for (const m of prose.toLowerCase().matchAll(/[a-z]+/g)) {
    const n = words[m[0]];
    if (n !== undefined) out.add(n);
    else if (/^defaults?$/.test(m[0])) out.add('default');
  }
  return out;
}

/** The figures a text states: each number, in digits or in words, and the word default. */
export const figuresOf = (text: string): Set<string> => figures(text, STATED);

/** The figures of `text` that none of `backing` states. */
export function unbacked(text: string, backing: readonly string[], since = ''): string[] {
  const held = new Set([...figures(backing.join('\n'), BACKING), ...figuresOf(since)]);
  return [...figuresOf(text)].filter((f) => !held.has(f));
}

const listed = (xs: readonly string[]): string => xs.map((x) => (x === 'default' ? 'a default' : x)).join(', ');

export interface DecisionWrite {
  readonly ref: string;
  /** The record's page, where its person accepts it themselves. */
  readonly url?: string | undefined;
  /** The record as it stood; null for a new one. */
  readonly was: Pick<PlacedRow, 'status' | 'decision'> | null;
  readonly status: string;
  readonly decision: string;
  readonly said: readonly string[];
  readonly minor: boolean;
  /** Whether the Decision as it stood was written by a person's own hand; a write that leaves it as it is brings their own words into force. */
  readonly own?: boolean;
  /** Whether the write is a ruling, whose note carries the person's words. */
  readonly ruled?: boolean;
  /** The Decisions, once in force, the write carries in; they back it as the record's own did. */
  readonly carried?: readonly string[] | undefined;
}

/**
 * Refuses an agent's write that brings a Decision into force with no words of its person behind it, or with a figure those words do not state.
 * A person's own write, a proposed record, and a pending revision pass: a person reads those and accepts them. So does a
 * Decision its person wrote with their own hand, and one that was in force before and returns as it stood. A change to an
 * accepted record that carries in Decisions once in force is backed by them: every figure it states must be theirs or its own.
 */
export function checkSaid(p: Pick<Principal, 'agent' | 'surface'>, w: DecisionWrite): void {
  if (!isAgent(p) || w.status !== 'accepted') return;
  // A Decision that was in force once had its person's word then: one that returns as it stood brings nothing new.
  const fresh = !w.was || w.was.status === 'proposed' || w.was.status === 'declined';
  if (w.was?.decision === w.decision && (!fresh || w.own)) return;
  const add = w.ruled ? 'rule it with note: what your person said, in their own words' : 'add said: to the header, a list of what they said in their own words, or the choice they picked as it was put to them';
  const page = w.url ? `, or have its person accept it on its page, ${w.url}` : ', or write it proposed and its person accepts it';
  const carried = !fresh && !!w.carried?.length;
  if (!w.said.length && !carried && (fresh || !w.minor)) {
    throw badRequest(`${w.ref}'s Decision would bind with no words of its person behind it (VAN-0015). A Decision holds only what its person decided: ${add}. What you worked out goes under ## Design, which binds nobody${page} ${GUIDE}`);
  }
  const missing = unbacked(w.decision, w.said, fresh ? '' : [w.was!.decision, ...(w.carried ?? [])].join('\n'));
  if (missing.length) {
    throw badRequest(`${w.ref}'s Decision states ${listed(missing)}, and none of its person's words in said: does (VAN-0015). A figure an agent chose is advice, never a ruling: move it under ## Design, or quote in said: where its person said it${page} ${GUIDE}`);
  }
}

/** The refusal `checkSaid` would give, or undefined when the write is backed: a change to an accepted record waits as a revision instead (VAN-3087). */
export function unbackedSaid(p: Pick<Principal, 'agent' | 'surface'>, w: DecisionWrite): HttpError | undefined {
  try {
    checkSaid(p, w);
    return undefined;
  } catch (err) {
    if (err instanceof HttpError) return err;
    throw err;
  }
}

/**
 * Whether a record's Decision, as it stands, was written by a person's own hand: the revision that first held these words was no agent's.
 * A record whose words no revision holds (one split by a migration) answers no.
 */
export async function ownWords(db: Db, row: Pick<PlacedRow, 'id' | 'decision'>): Promise<boolean> {
  const first = await db.query<{ own: boolean }>(
    `select (r.agent is null and r.surface <> 'mcp') as own from decision_revisions r
      where r.decision_id = $1 and r.snapshot ->> 'decision' = $2
        and r.created_at > coalesce((select max(x.created_at) from decision_revisions x where x.decision_id = $1 and x.snapshot ->> 'decision' is distinct from $2), '-infinity')
      order by r.created_at limit 1`,
    [row.id, row.decision],
  );
  return first[0]?.own === true;
}

/** Refuses a position line that states a figure its Decision does not: the line is built from the Decision alone. */
export function checkLine(ref: string, line: string | undefined, title: string, decision: string): void {
  if (!line) return;
  const missing = unbacked(line, [title, decision]);
  if (missing.length) throw badRequest(`${ref}'s position line states ${listed(missing)}, and its Decision does not. The line is built from the Decision alone (VAN-0015): its Design, Context, and Consequences bind nobody. Take it out of the line, or have its person decide it ${GUIDE}`);
}

/** Words in a row an agent's text may not copy from what its person said (VAN-0030). */
const COPY_RUN = 8;

/** A text's words for the copy check: code, links, and citations are names, never speech. */
function spoken(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+/g, ' ').replace(CITATION_TOKEN, ' ');
  return prose.toLowerCase().match(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu) ?? [];
}

function runs(words: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + COPY_RUN <= words.length; i++) out.push(words.slice(i, i + COPY_RUN).join(' '));
  return out;
}

/** What a record shows every reader, as one text: everything but what its person said. */
export interface Shown {
  readonly title: string;
  readonly context: string;
  readonly decision: string;
  readonly design?: string | undefined;
  readonly consequences: string;
  readonly alternatives: readonly { readonly option: string; readonly rejected: string }[];
  readonly position?: { readonly line?: string | undefined } | null | undefined;
  /** Its reasons, as a write names them or as its row does. */
  readonly restsOn?: readonly { readonly says?: string | undefined }[] | undefined;
  readonly rests_on?: readonly { readonly says?: string | undefined }[] | undefined;
}

export const shownOf = (r: Shown): string => [r.title, r.context, r.decision, r.design ?? '', r.consequences, ...r.alternatives.flatMap((a) => [a.option, a.rejected]), r.position?.line ?? '', ...(r.restsOn ?? r.rests_on ?? []).map((l) => l.says ?? '')].join('\n');

/**
 * The first run of words a text copies from what its person said and `since` did not hold, or undefined.
 * A choice picked on a card ("Asked: ... Answered: ...") is the agent's own question, so it is never speech to copy.
 */
export function copiedRun(said: readonly string[], text: string, since = ''): string | undefined {
  const theirs = said.filter((l) => !/^\s*Asked:/.test(l)).flatMap((l) => runs(spoken(l)));
  if (!theirs.length) return undefined;
  const mine = new Set(runs(spoken(text)));
  const held = new Set(runs(spoken(since)));
  return theirs.find((r) => mine.has(r) && !held.has(r));
}

/**
 * Refuses an agent's write that copies its person's words into what every reader sees. Only the people who decided a
 * record read what they said as they said it (VAN-0030): the agent writes the rest in its own words. Text the record
 * held before the write passes, and so does a person's own write.
 */
export function checkCopied(p: Pick<Principal, 'agent' | 'surface'>, ref: string, said: readonly string[], text: string, since = ''): void {
  if (!isAgent(p)) return;
  const run = copiedRun(said, text, since);
  if (run) throw badRequest(`${ref} copies its person's words into what every reader sees ("${run}"). Only the people who decided a record read what they said as they said it (VAN-0030): write its title, Context, Decision, Design, and the rest in your own plain words, and keep theirs in said: alone ${GUIDE}`);
}

/** Refuses an agent's change to an accepted record's Design that gives no reason; with one, it needs no ruling. */
export function checkDesignReason(p: Pick<Principal, 'agent' | 'surface'>, row: Pick<PlacedRow, 'status' | 'design' | 'prefix' | 'number'>, design: string, message: string | undefined): void {
  if (!isAgent(p) || row.status !== 'accepted' || design === row.design || message?.trim()) return;
  throw badRequest(`${refOf(row)}'s Design changes with a reason: send the write again with a message that says why the new way is better. A Design is advice, so it needs no ruling, and the history keeps the reason (VAN-0015) ${GUIDE}`);
}

/**
 * Why nobody has run each record's Design yet, by record id. A record with a Design that is proposed or in force is unproven
 * until one item that follows it (linked `decision`) is done; a record with no Design, or one work proved, is absent.
 */
export async function unprovenOf(db: Db, rows: readonly Pick<PlacedRow, 'id' | 'status' | 'design'>[]): Promise<Map<string, string>> {
  const open = rows.filter((r) => r.design.trim() && (r.status === 'proposed' || r.status === 'accepted')).map((r) => r.id);
  if (!open.length) return new Map();
  const counts = await db.query<{ id: string; items: number; done: number }>(
    `select l.target as id, count(*)::int as items, (count(*) filter (where i.class = 'done'))::int as done
       from item_links l join items i on i.id = l.item_id
      where l.rel = 'decision' and l.target = any($1::text[]) group by l.target`,
    [open],
  );
  const by = new Map(counts.map((c) => [c.id, c]));
  const out = new Map<string, string>();
  for (const id of open) {
    const c = by.get(id);
    if (c && c.done > 0) continue;
    out.set(id, !c ? 'nobody has run its Design: no work follows it yet' : `nobody has run its Design: ${c.items === 1 ? 'the one item that follows it is not done' : `none of the ${c.items} items that follow it is done`}`);
  }
  return out;
}

export interface Leaning {
  readonly ref: string;
  readonly registry: RegistryRow;
  /** Whether the write leaves the record in force. */
  readonly accepted: boolean;
  /** The records it names as related, by id. */
  readonly related: readonly string[];
  /** Its prose, whose citations lean on a record as its related list does. */
  readonly prose: string;
  /** The record's own id, which it never leans on. */
  readonly self?: string | undefined;
}

/**
 * What an agent's record in force builds on where it leans on a record whose Design nobody has run: that record's
 * Decision alone, for the Design binds nobody until work proves it (VAN-0015). Answers what the history adds, and tells
 * the writer when the write did not say so itself (`builds: { SHOP-2001: decision }`).
 */
export async function buildsOn(db: Db, p: Pick<Principal, 'agent' | 'surface' | 'orgId'>, w: Leaning, builds: Readonly<Record<string, 'decision'>> | undefined, tell: Tell): Promise<string> {
  if (!isAgent(p) || !w.accepted) return '';
  const ids = new Set(w.related);
  for (const m of w.prose.matchAll(CITATION_TOKEN)) {
    const row = await placedByRef(db, p.orgId, m[1]!, w.registry.id);
    if (row) ids.add(row.id);
  }
  if (w.self) ids.delete(w.self);
  if (!ids.size) return '';
  const rows = await placedByIds(db, p.orgId, [...ids]);
  const unproven = await unprovenOf(db, rows);
  const leaning = rows.filter((r) => unproven.has(r.id));
  if (!leaning.length) return '';
  const answered = new Set(Object.keys(builds ?? {}).map((k) => k.trim().toUpperCase()));
  const open = leaning.filter((r) => !answered.has(refOf(r).toUpperCase())).map((r) => refOf(r));
  if (open.length) tell(`${w.ref} builds on the Decision alone of ${open.join(', ')}: nobody has run ${open.length === 1 ? 'its Design' : 'their Designs'}, so nothing rests on ${open.length === 1 ? 'it' : 'them'} yet. If it needs a Design, set it to status: proposed until an item that follows that record is done ${GUIDE}`);
  return ` (builds on the Decision alone of ${leaning.map((r) => refOf(r)).join(', ')})`;
}
