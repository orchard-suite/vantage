/**
 * Words an accepted record retired (VAN-0013, VAN-3072), found in text an
 * agent reads or writes. Agents learn their words from what the hub hands
 * them, so a read or a write of text that still holds a retired word says
 * which word replaces it, in one line. A name in code font is what a file
 * types and is left out.
 */
import type { Db } from '../db/db.ts';
import { OLD_WORDS_OPEN } from './read-lines.ts';
import type { Retire } from '../decisions/types.ts';

export interface RetiredWord {
  readonly name: string;
  readonly use: string;
  /** The record that retired it, as its citation. */
  readonly by: string;
}

/** Every name an accepted record of the organization retires. */
export async function retiredWords(db: Db, orgId: string): Promise<RetiredWord[]> {
  const rows = await db.query<{ prefix: string; number: number; retires: Retire[] }>(
    "select r.prefix, d.number, d.retires from decisions d join decision_registries r on r.id = d.registry_id where d.org_id = $1 and d.status = 'accepted' and jsonb_array_length(d.retires) > 0",
    [orgId],
  );
  return rows.flatMap((r) => r.retires.map((x) => ({ name: x.name, use: x.use, by: `${r.prefix}-${String(r.number).padStart(4, '0')}` })));
}

/** A retired word of prose, such as Desk or hand-out, as opposed to a name a file types, such as `people: true`. Only a word of prose is left alone in code font. */
export const PROSE_WORD = /^[A-Za-z][A-Za-z -]*$/;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The pattern that finds a retired name as a whole word, plural too. A name
 * that starts with a capital names a page and matches only as written; any
 * other matches in any case. The same rule as the hub's stale-reference
 * detector, in JavaScript.
 */
export function namePattern(name: string): RegExp {
  return new RegExp(`(?<![\\w-])${escape(name)}s?(?![\\w-])`, /^[A-Z]/.test(name) ? '' : 'i');
}

/** The same pattern for Postgres, `~` when it keeps its case and `~*` when not. */
export function namePatternSql(name: string): { op: '~' | '~*'; pattern: string } {
  const pg = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { op: /^[A-Z]/.test(name) ? '~' : '~*', pattern: `(^|[^[:alnum:]_-])${pg}s?($|[^[:alnum:]_-])` };
}

/** The retired words a text uses, once each, a word of prose only outside code font; a record that retires a word may name it. */
export function wordsUsed(text: string, words: readonly RetiredWord[], self?: string): RetiredWord[] {
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const seen = new Set<string>();
  return words.filter((w) => w.by !== self && !seen.has(w.name) && namePattern(w.name).test(PROSE_WORD.test(w.name) ? prose : text) && seen.add(w.name));
}

/** One line that names each retired word a text holds and what replaces it, or nothing. */
export function retiredLine(used: readonly RetiredWord[]): string {
  if (!used.length) return '';
  const each = used.map((w) => `${w.name}: say ${w.use} (${w.by})`).join('; ');
  return `${OLD_WORDS_OPEN}when they mean Vantage's idea: ${each}. Speak the new word, and patch the text unless it quotes a person or tells history (guide#vantages-words) ---`;
}
