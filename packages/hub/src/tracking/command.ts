/**
 * The command form (VAN-3042): a query followed by `|` and a change,
 * applied to each item the query found. Each change is the verb a single
 * act calls (move, put, hold, release, watch, note, link, discard, restore), so it is an
 * event through the one gate and may make only what a person may make by
 * hand. It never reports work done on a kind whose state comes from proof
 * (VAN-3009): that stays one item at a time, with its note. Items are
 * taken in key order, a page at a time, and the answer says what changed,
 * what the gate refused, and the command that goes on past them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { reachOf, findItem } from './access.ts';
import { attests } from './gate.ts';
import { isWorked } from './worked.ts';
import { find } from './read.ts';
import { compileQuery } from './query-compile.ts';
import { queryText, type ChangeClause } from './query.ts';
import { hold, link, move, note, put, release, watch, type WriteAnswer } from './write.ts';
import { linkText } from './links.ts';
import { discard, restore } from './discard.ts';
import { tagsAfter } from './tags.ts';
import { NOTE_MAX } from './state.ts';
import { keepFirst, plainAtDoor } from '../writing/words-door.ts';

/** The most items one command changes; past it, the answer names the command that reads on. */
export const COMMAND_PAGE = 50;

export interface CommandAnswer {
  readonly query: string;
  /** Items the query found, in all. */
  readonly total: number;
  /** One line per change made or refused, in order. */
  readonly lines: readonly string[];
  readonly changed: number;
  readonly unchanged: number;
  readonly refused: number;
  /** The command that changes the next page, while items are left. */
  readonly next?: string;
}

const yes = (field: string, v: string): boolean => {
  if (['yes', 'true'].includes(v)) return true;
  if (['no', 'false'].includes(v)) return false;
  throw badRequest(`${field}: is yes or no`);
};

/** The changes, checked before any item is touched, so a command with a bad change changes nothing. */
function plan(change: readonly ChangeClause[]): ChangeClause[] {
  const moves = change.filter((c) => c.field === 'move');
  if (moves.length > 1) throw badRequest('a command makes at most one move');
  const notes = change.filter((c) => c.field === 'note');
  if (notes.length > 1) throw badRequest('a command carries at most one note');
  if (change.some((c) => c.field === 'discard')) {
    if (change.some((c) => c.field !== 'discard' && c.field !== 'note')) throw badRequest('a discard stands alone in a command, with its note: | discard note: made twice by an import');
    if (!change.some((c) => c.value.trim())) throw badRequest('a discard says why: | discard note: made twice by an import');
  }
  if (change.some((c) => c.field === 'restore') && change.some((c) => c.field !== 'restore' && c.field !== 'note')) throw badRequest('a restore stands alone in a command, with its note if any: is: discarded kind: PER | restore note: they were real');
  for (const c of change) {
    if (c.field === 'label' && c.value.indexOf('=') < 1) throw badRequest('label: in a change is name=value, or name= to clear it');
    if (!c.value && c.field !== 'note' && c.field !== 'discard' && c.field !== 'restore') throw badRequest(`${c.field}: needs a value`);
    if (c.field === 'watch') yes('watch', c.value);
  }
  return [...change];
}

/** Applies one change to one item through the verb a single act calls. */
async function apply(ctx: AppContext, p: Principal, key: string, c: ChangeClause, noteText: string | undefined, idem: string | undefined): Promise<WriteAnswer | undefined> {
  switch (c.field) {
    case 'move': {
      const f = await findItem(ctx, p, key);
      const def = f.kind.definition;
      const m = def.moves.find((x) => x.from === f.item.state && x.to === c.value);
      if (m && isWorked(def) && attests(def, m)) throw badRequest(`${key}'s state comes from its proof; a command never reports it done. Link its proof, or report it done alone with its note`);
      return move(ctx, p, key, { to: c.value, note: noteText }, idem);
    }
    case 'note':
      return undefined;
    case 'label': {
      const at = c.value.indexOf('=');
      const name = c.value.slice(0, at);
      const raw = c.value.slice(at + 1);
      const f = await findItem(ctx, p, key);
      const l = f.kind.definition.labels.find((x) => x.name === name);
      const value = raw === '' ? null : l && (l.type === 'number' || l.type === 'money') && !Number.isNaN(Number(raw)) ? Number(raw) : raw;
      return put(ctx, p, { item: key, labels: { [name]: value } }, idem);
    }
    case 'tag': {
      // A word adds a tag and a word after a dash takes one off; the item keeps the rest (VAN-3219).
      const f = await findItem(ctx, p, key);
      return put(ctx, p, { item: key, tags: tagsAfter(f.item.tags, c.value) }, idem);
    }
    case 'owner':
      return put(ctx, p, { item: key, owner: c.value === 'none' ? null : c.value }, idem);
    case 'scope':
      return put(ctx, p, { item: key, scope: c.value === 'none' ? null : c.value }, idem);
    case 'parent': {
      if (c.value !== 'none') return put(ctx, p, { item: key, parent: c.value.toUpperCase() }, idem);
      const f = await findItem(ctx, p, key);
      const parent = f.item.links.find((l) => l.rel === 'part-of');
      if (!parent) return { status: 'unchanged', line: `unchanged: ${key} is part of nothing`, key };
      return link(ctx, p, key, { rel: 'part-of', target: await linkText(ctx, 'part-of', parent.target), remove: true }, idem);
    }
    case 'plan':
      return put(ctx, p, { item: key, plan: c.value === 'none' ? null : c.value }, idem);
    case 'delegate':
      return put(ctx, p, { item: key, delegate: ['yes', 'true'].includes(c.value) ? true : ['no', 'false'].includes(c.value) ? false : c.value }, idem);
    case 'watch':
      return watch(ctx, p, key, yes('watch', c.value), idem);
    case 'hold':
      return hold(ctx, p, key, c.value, idem);
    case 'release':
      return release(ctx, p, key, c.value, idem);
    case 'discard':
      return discard(ctx, p, key, { note: c.value || noteText || '' }, idem);
    case 'restore':
      return restore(ctx, p, key, { note: c.value || noteText }, idem);
  }
}

/** A command's words for a person, which every item it changes will carry: read once, before any of them changes (VAN-0014 point 5). */
async function plainChanges(ctx: AppContext, p: Principal, changes: readonly ChangeClause[]): Promise<{ readonly changes: readonly ChangeClause[]; readonly was: Readonly<Record<string, string>> }> {
  const alone = changes.every((c) => c.field === 'note');
  const told = changes.flatMap((c, i) => (c.value && (c.field === 'discard' || c.field === 'restore' || (c.field === 'note' && !alone)) ? [{ at: String(i), is: 'Why', text: c.value, max: NOTE_MAX }] : []));
  const plain = told.length ? await plainAtDoor(ctx, p, { what: 'telling', place: 'command', pieces: told }) : undefined;
  return plain ? { changes: changes.map((c, i) => ({ ...c, value: plain.now.get(String(i)) ?? c.value })), was: plain.was } : { changes, was: {} };
}

/**
 * Runs a command as the caller. `key` is the caller's idempotency key for
 * the whole command; each change carries it with its item and its place,
 * so a command sent twice makes each change once.
 */
export async function runCommand(ctx: AppContext, p: Principal, text: string, key: string | undefined): Promise<CommandAnswer> {
  const reach = await reachOf(ctx, p);
  const { parsed, find: q } = await compileQuery(ctx, p, reach, text);
  if (!parsed.change.length) throw badRequest('a command is a query, then |, then the change: kind: SW state: todo | label: size=M');
  const planned = plan(parsed.change);
  const { changes, was } = await plainChanges(ctx, p, planned);
  const noteText = changes.find((c) => c.field === 'note')?.value;
  const acts = changes.filter((c) => c.field !== 'note');
  const r = await find(ctx, p, { ...q, sort: { by: 'key', desc: false }, limit: COMMAND_PAGE }, reach);
  const lines: string[] = [];
  let changed = 0;
  let unchanged = 0;
  let refused = 0;
  for (const row of r.rows) {
    const steps = acts.length ? acts : [{ field: 'note' as const, value: noteText ?? '' }];
    for (const [i, c] of steps.entries()) {
      const idem = key ? `${key}:${row.key}:${i}` : undefined;
      try {
        const a = c.field === 'note' && !acts.length ? await note(ctx, p, row.key, c.value, idem) : await apply(ctx, p, row.key, c, noteText, idem);
        if (!a) continue;
        if (idem) await keepFirst(ctx, p.orgId, idem, was);
        if (a.status === 'unchanged') unchanged++;
        else changed++;
        lines.push(a.line);
      } catch (err) {
        refused++;
        lines.push(`${row.key} refused: ${(err as Error).message}`);
        break;
      }
    }
  }
  const last = r.rows[r.rows.length - 1];
  const more = r.total > r.rows.length && last;
  return { query: queryText(parsed), total: r.total, lines, changed, unchanged, refused, ...(more ? { next: queryText(parsed, { after: last.key }) } : {}) };
}

/** A command's answer in lines, for the text space. */
export function commandText(a: CommandAnswer): string {
  const head = `${a.total} item${a.total === 1 ? '' : 's'} matched; ${a.changed} changed, ${a.unchanged} unchanged, ${a.refused} refused`;
  return [head, ...a.lines, ...(a.next ? [`more: the next ${COMMAND_PAGE} are changed by {"command": ${JSON.stringify(a.next)}}`] : [])].join('\n');
}
