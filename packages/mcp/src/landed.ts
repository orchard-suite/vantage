/**
 * A session finishes what it landed (VAN-5035). When an agent ends its
 * turn, the Stop hook reads the commits this session made (the lines git
 * prints for each, `[branch 1a2b3c4] subject`, in the session's
 * transcript), keeps the ones that landed on the default branch, and the
 * items of the repository's kinds they name. Each item still under way
 * with a Done when line open, past the lines those commits say they meet,
 * stops the turn once, with its open lines: tick what is met, finish, or
 * say in a note what is left and whose turn it is.
 */
import type { Rest } from './hub-http.ts';

/** At most this many items are named in one stop. */
export const LANDED_MAX = 8;

/** The commits a session's transcript shows git making: `[main 1a2b3c4] feat: ...`, once each. */
export function commitsIn(transcript: string): string[] {
  const out: string[] = [];
  for (const m of transcript.matchAll(/\[[^\]\s"\\]+(?: \(root-commit\))? ([0-9a-f]{7,40})\] /g)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** An item a landed commit names, with the lines its commits say they meet. */
export interface Landed {
  readonly key: string;
  readonly meets: readonly number[];
}

/** The items of these kinds that commit messages name, with the lines their `Meets:` trailers name. */
export function landedIn(messages: readonly string[], kinds: readonly string[]): Landed[] {
  const prefixes = kinds.filter(Boolean).map((k) => k.replace(/[^A-Za-z0-9]/g, ''));
  if (!prefixes.length) return [];
  const key = new RegExp(`(?<![A-Za-z0-9_-])((?:${prefixes.join('|')})-\\d+)(?![A-Za-z0-9_]|-\\d)`, 'g');
  const found = new Map<string, Set<number>>();
  for (const message of messages) {
    for (const line of message.split('\n')) {
      const meets = /^meets:\s*(.*)$/i.exec(line.trim());
      if (meets) {
        for (const part of meets[1]!.split(/[\s,]+/)) {
          const one = /^#?([A-Za-z][A-Za-z0-9]*-\d+)#(\d{1,3})$/.exec(part);
          if (one && prefixes.includes(one[1]!.slice(0, one[1]!.lastIndexOf('-')))) (found.get(one[1]!) ?? found.set(one[1]!, new Set()).get(one[1]!)!).add(Number(one[2]));
        }
        continue;
      }
      for (const m of line.matchAll(key)) if (!found.has(m[1]!)) found.set(m[1]!, new Set());
    }
  }
  return [...found].map(([k, set]) => ({ key: k, meets: [...set].sort((a, b) => a - b) }));
}

/** What the hub's card says of an item, as far as the hook reads it. */
export interface LandedCard {
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly criteria?: readonly { readonly n: number; readonly text: string; readonly tick: unknown }[];
}

/** The reason the turn stops, or nothing when every landed item is finished or has no open line. */
export function landedReason(cards: readonly LandedCard[], landed: readonly Landed[], link: (key: string) => string): string | undefined {
  const open: string[] = [];
  for (const c of cards) {
    if (c.class !== 'in-progress') continue;
    const met = new Set(landed.find((l) => l.key === c.key)?.meets ?? []);
    const lines = (c.criteria ?? []).filter((x) => !x.tick && !met.has(x.n));
    if (!lines.length) continue;
    open.push(`- [${c.key} (${c.title})](${link(c.key)}): ${lines.map((x) => `#${x.n} ${x.text}`).join('; ')}`);
  }
  if (!open.length) return undefined;
  const shown = open.slice(0, LANDED_MAX);
  const more = open.length > shown.length ? `\n- and ${open.length - shown.length} more` : '';
  return `This session landed commits for work that is still under way with lines of its Done when open:\n${shown.join('\n')}${more}\nFor each: tick what is met with its evidence (run a (live) line's check yourself), finish the item, or say in a note what is left and whose turn it is. A (person) line waits on its person; name it in your reply.`;
}

/** Reads the cards of the landed items and says why the turn stops, if it does. */
export async function landedCheck(rest: Rest, hub: string, workspace: string, landed: readonly Landed[]): Promise<string | undefined> {
  if (!landed.length) return undefined;
  const res = await rest('GET', `/items?keys=${encodeURIComponent(landed.map((l) => l.key).join(','))}`);
  const { items } = (await res.json()) as { items: { card?: LandedCard }[] };
  const base = hub.replace(/\/+$/, '');
  return landedReason(items.flatMap((x) => (x.card ? [x.card] : [])), landed, (key) => `${base}/w/${workspace}/work/${key}`);
}
