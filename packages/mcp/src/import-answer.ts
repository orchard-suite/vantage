/**
 * What an import answers (VAN-3027), the same for a dry run and a real
 * one: counts by kind, state, and owner, the links and notes and files it
 * brings, and every value the mapping could not place. A bridge sends a
 * big import in batches and adds their answers up here before it tells
 * the agent.
 */

import { PENDING_PEOPLE } from '@vantage/connectors';

export interface ImportCounts {
  readonly tickets: number;
  /** Tickets that become new items. */
  readonly create: number;
  /** Tickets an item already came from, matched by its ref: nothing is made twice. */
  readonly kept: number;
  /** Tickets the mapping leaves out by their state (mapped to ~), by kind and state value, as `SHOP Fixed`. */
  readonly left: Readonly<Record<string, number>>;
  readonly kinds: Readonly<Record<string, number>>;
  /** By kind and state, as `SHOP doing`. */
  readonly states: Readonly<Record<string, number>>;
  readonly owners: Readonly<Record<string, number>>;
  /** By relation; one that names a ticket left behind reads `waits-on ticket`. */
  readonly links: Readonly<Record<string, number>>;
  readonly notes: number;
  /** Of the notes, the ones a request's asker reads too; the rest are the team's. */
  readonly public?: number;
  readonly files: number;
}

export interface ImportAnswer {
  readonly dryRun: boolean;
  readonly phase: 'items' | 'links';
  /** The kind the import writes, by its address, as `unmapped` and `kindStates` name it. A hub that still keys them by a kind's code sends none. */
  readonly kind?: string;
  readonly counts: ImportCounts;
  /** What could not be placed, by what it is and its value, with how many tickets. */
  readonly unmapped: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Each ticket's item, and the files it holds, once it has one. */
  readonly items: readonly { readonly ticket: string; readonly item: string; readonly files: readonly string[] }[];
  /** Links the links phase made. */
  readonly linked: number;
  /** The states of each kind the import writes, for a starter mapping to show beside its values. */
  readonly kindStates: Readonly<Record<string, readonly string[]>>;
  /** Per kind, the unplaced state values closed tickets hold, with how many; a starter suggests ~ where every ticket of a value is closed. */
  readonly resolved: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** The keys of the tickets left out by their state; a link to one links back to the ticket. */
  readonly leftOut: readonly string[];
}

/** What a mapping must place before a real run writes anything; the rest is reported and left off. */
export const BLOCKING = (what: string): boolean => what === 'kinds' || what === 'connector' || what === 'defaults' || what.startsWith('state ');

const add = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): Record<string, number> => {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return out;
};

export const EMPTY_COUNTS: ImportCounts = { tickets: 0, create: 0, kept: 0, left: {}, kinds: {}, states: {}, owners: {}, links: {}, notes: 0, files: 0 };

const sumNested = (rows: readonly Readonly<Record<string, Readonly<Record<string, number>>>>[]): Record<string, Record<string, number>> => {
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) for (const [what, values] of Object.entries(r)) out[what] = add(out[what] ?? {}, values);
  return out;
};

/** The answers of many batches as one. */
export function sumAnswers(answers: readonly ImportAnswer[]): ImportAnswer {
  const first = answers[0];
  const counts = answers.reduce<ImportCounts>(
    (c, a) => ({
      tickets: c.tickets + a.counts.tickets,
      create: c.create + a.counts.create,
      kept: c.kept + a.counts.kept,
      left: add(c.left, a.counts.left),
      kinds: add(c.kinds, a.counts.kinds),
      states: add(c.states, a.counts.states),
      owners: add(c.owners, a.counts.owners),
      links: add(c.links, a.counts.links),
      notes: c.notes + a.counts.notes,
      public: (c.public ?? 0) + (a.counts.public ?? 0),
      files: c.files + a.counts.files,
    }),
    EMPTY_COUNTS,
  );
  return {
    dryRun: first?.dryRun ?? true,
    phase: first?.phase ?? 'items',
    ...(first?.kind ? { kind: first.kind } : {}),
    counts,
    unmapped: sumNested(answers.map((a) => a.unmapped)),
    items: answers.flatMap((a) => a.items),
    linked: answers.reduce((n, a) => n + a.linked, 0),
    kindStates: Object.assign({}, ...answers.map((a) => a.kindStates)),
    resolved: sumNested(answers.map((a) => a.resolved)),
    leftOut: [...new Set(answers.flatMap((a) => a.leftOut))],
  };
}

const listed = (r: Readonly<Record<string, number>>, most = 12): string => {
  const e = Object.entries(r).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return e.length ? `${e.slice(0, most).map(([k, v]) => `${k} ${v}`).join(', ')}${e.length > most ? `, and ${e.length - most} more` : ''}` : 'none';
};

/** An import's answer as an agent reads it: a few lines of counts, then what the mapping must still place. */
export function importText(a: ImportAnswer, extra: { readonly from?: string; readonly mapping?: string; readonly files?: number } = {}): string {
  const c = a.counts;
  const left = Object.values(c.left).reduce((n, v) => n + v, 0);
  const lines = [`${a.dryRun ? 'dry run, nothing written' : 'imported'}${extra.from ? ` from ${extra.from}` : ''}: ${c.tickets} tickets, ${c.create} ${a.dryRun ? 'to create' : 'created'}, ${c.kept} already here (matched by ref), ${left} left out`];
  if (left) lines.push(`left out by state: ${listed(c.left)}`);
  lines.push(`by kind: ${listed(c.kinds)}`, `by state: ${listed(c.states)}`, `by owner: ${listed(c.owners)}`, `links: ${listed(c.links)}`, `notes ${c.notes}${c.public ? ` (${c.public} public, ${c.notes - c.public} for the team)` : ''}, files ${c.files}${extra.files !== undefined ? ` (${extra.files} sent)` : ''}`);
  if (!a.dryRun) lines.push(`links made: ${a.linked}`);
  const gaps = Object.entries(a.unmapped);
  if (gaps.length) {
    lines.push('', 'not mapped:');
    for (const [what, values] of gaps.sort((x, y) => Number(BLOCKING(y[0])) - Number(BLOCKING(x[0])) || x[0].localeCompare(y[0]))) lines.push(`  ${what}${BLOCKING(what) ? ' (must be mapped before a real run)' : ''}: ${listed(values, 20)}`);
  }
  if (a.dryRun) lines.push('', gaps.some(([w]) => BLOCKING(w)) ? `map what must be mapped${extra.mapping ? ` in ${extra.mapping}` : ''}, then dry-run again` : 'run it again with dryRun: false to write it; the real run answers these same counts');
  return lines.join('\n');
}

/** The fields a reader's tickets usually carry: where they stand, what kind of work, and who works it. */
export interface FieldNames {
  readonly state: string;
  readonly type?: string | undefined;
  readonly owner?: string | undefined;
}

type Counted = Readonly<Record<string, Readonly<Record<string, number>>>>;

/**
 * A starter mapping from what a dry run could not place: each value with
 * an empty place to fill in, and each kind's states beside it. A state
 * every one of whose tickets the tracker marks resolved gets ~, which
 * leaves those tickets out; any other state gets "" to fill in.
 */
export function starterMapping(names: FieldNames, kind: string, u: Counted, states: Readonly<Record<string, readonly string[]>>, connector: string | undefined, resolved: Counted = {}): string {
  const q = (v: string): string => JSON.stringify(v);
  const lines = ['# What each field of the tickets becomes in the hub. Fill in every "" and check every ~, then dry-run again.', `connector: ${connector ?? '~  # the connector ticket links back name: save one in the kind\'s space first'}`];
  if (names.type) {
    const types = Object.keys(u[`${names.type} (went to ${kind})`] ?? {});
    lines.push(`type: ${q(names.type)}`, types.length ? `kinds:  # each value to a kind, by its address; one left out goes to ${kind}` : 'kinds: {}', ...types.map((t) => `  ${q(t)}: ${kind}`));
  }
  lines.push(`state: ${q(names.state)}`, 'states:');
  const kinds = [...new Set([kind, ...Object.keys(u).filter((k) => k.startsWith('state ')).map((k) => k.slice(6))])];
  for (const k of kinds) {
    lines.push(`  ${k}:  # ${(states[k] ?? []).join(', ') || 'no such kind'}; ~ leaves a state's tickets out`);
    for (const [v, n] of Object.entries(u[`state ${k}`] ?? {}).filter(([v]) => v !== '(no value)')) lines.push(`    ${q(v)}: ${resolved[k]?.[v] === n ? '~  # resolved in the tracker: closed work stays there' : '""'}`);
  }
  if (names.owner) lines.push(`owner: ${q(names.owner)}`);
  const people = Object.keys(u['people'] ?? {});
  const pending = Object.keys(u[PENDING_PEOPLE] ?? {});
  lines.push(
    people.length ? 'people:  # each login or email to a person\'s email in the hub, team:<slug>, or ~ to leave them out' : 'people: {}  # each login or email to a person\'s email in the hub, team:<slug>, or ~ to leave them out',
    ...people.map((p) => `  ${q(p)}: ~`),
    // A person the hub does not know yet comes in as a pending person; an email joins them to their account when they sign in.
    ...pending.map((p) => `  # ${q(p)}: "<their email>"  # comes in as a pending person`),
  );
  const fields = Object.keys(u['fields with no mapping'] ?? {});
  lines.push(fields.length ? 'labels:  # each field, custom fields among them, to { label: <name> }, { scope: { <value>: <scope id> } }, { section: <heading> } for prose, or ~ to leave it out' : 'labels: {}', ...fields.map((f) => `  ${q(f)}: ~`));
  lines.push('dates: {}  # { created: <date label>, closed: <date label> } keeps when each ticket was opened and closed');
  lines.push('defaults: {}  # { owner: <email or team:slug>, scope: <scope id> } places a ticket with no owner or no scope');
  return `${lines.join('\n')}\n`;
}
