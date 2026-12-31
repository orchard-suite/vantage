/**
 * Names in the box that writes a note. Typing `@` offers the people who can
 * read the place; the box shows `@Name`, and the hub gets `<@id>` in its
 * place, so a name still means the same person after they change it.
 */
import { get } from './api.ts';

export interface Nameable {
  readonly id: string;
  readonly label: string;
}

/** Sprout, offered beside the people: it answers in the thread. It is called by its name, which the hub reads as it stands. */
export const SPROUT: Nameable = { id: 'sprout', label: 'Sprout' };

/** How far back from the caret an `@` still starts a name. */
const MAX_QUERY = 40;
const MAX_OFFERED = 6;

/** The `@` being typed at the caret and the words after it, or undefined when the caret is not in one. */
export function mentionQuery(text: string, caret: number): { readonly start: number; readonly query: string } | undefined {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0 || caret - at > MAX_QUERY) return undefined;
  if (at > 0 && !/\s/.test(before[at - 1]!)) return undefined;
  const query = before.slice(at + 1);
  if (/[\n<>@]/.test(query)) return undefined;
  return { start: at, query };
}

/** People whose name starts a word with the query, those starting the whole name first. */
export function matchPeople(people: readonly Nameable[], query: string): Nameable[] {
  const q = query.trim().toLowerCase();
  const hit = (p: Nameable): number => {
    const name = p.label.toLowerCase();
    if (name.startsWith(q)) return 0;
    return name.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : -1;
  };
  return people
    .map((p) => ({ p, rank: hit(p) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.p.label.localeCompare(b.p.label))
    .slice(0, MAX_OFFERED)
    .map((x) => x.p);
}

/** The text with every whole `@Name` as `<@id>`; longer names first, so a name inside another never wins. */
export function encodeMentions(text: string, names: ReadonlyMap<string, string>): string {
  let out = text;
  for (const [label, id] of [...names].sort((a, b) => b[0].length - a[0].length)) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}.@<])@${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}@]|[.-][\\p{L}\\p{N}])`, 'gu'), `<@${id}>`);
  return out;
}

const asked = new Map<string, Promise<readonly Nameable[]>>();

/** The people a note at `url` may name, read once while the app is open; none when the hub does not say. */
export function peopleAt(url: string): Promise<readonly Nameable[]> {
  let p = asked.get(url);
  if (!p) {
    p = get<{ people: readonly Nameable[] }>(url).then(
      (r) => r.people,
      () => {
        asked.delete(url);
        return [];
      },
    );
    asked.set(url, p);
  }
  return p;
}
