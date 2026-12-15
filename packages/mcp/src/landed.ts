/**
 * A session finishes what it landed (VAN-5035). When an agent ends its
 * turn, the Stop hook reads the commits this session made (the lines git
 * prints for each, `[branch 1a2b3c4] subject`, in the session's
 * transcript), keeps the ones that landed on the default branch, and the
 * items of the repository's space they name: every key a space's work
 * carries is its code and a number (VAN-3144). Each item still under way
 * with a Done when line open, past the lines those commits say they meet,
 * stops the turn once, with its open lines: tick what is met, finish, or
 * say in a note what is left and whose turn it is. The session remembers
 * what it was asked, so an item is named again only once a new commit for
 * it lands (VAN-3136), and never when the session answered for it on the
 * item since that landing.
 */
import type { Rest } from './hub-http.ts';
import { REPLY_SHOWN } from './shown.ts';

/** At most this many items are named in one stop. */
export const LANDED_MAX = 8;

/** The commits a session's transcript shows git making: `[main 1a2b3c4] feat: ...`, once each. */
export function commitsIn(transcript: string): string[] {
  const out: string[] = [];
  for (const m of transcript.matchAll(/\[[^\]\s"\\]+(?: \(root-commit\))? ([0-9a-f]{7,40})\] /g)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** Every string in a value, depth first. */
function stringsOf(v: unknown, out: string[]): void {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, out);
}

/**
 * What the session itself wrote: the inputs of its own tool calls, a
 * command or a file it wrote. A commit it made carries its subject there;
 * a commit it only read about (a log, a show) carries it only in what a
 * tool printed, which this leaves out.
 */
export function writtenIn(transcript: string): string {
  const out: string[] = [];
  for (const line of transcript.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== 'object' || !('message' in entry)) continue;
    const message: unknown = entry.message;
    if (!message || typeof message !== 'object' || !('content' in message) || !Array.isArray(message.content)) continue;
    for (const block of message.content as unknown[]) {
      if (block && typeof block === 'object' && 'type' in block && block.type === 'tool_use' && 'input' in block) stringsOf(block.input, out);
    }
  }
  return out.join('\n');
}

/** A commit a session landed: its full SHA and its message. */
export interface LandedCommit {
  readonly sha: string;
  readonly message: string;
}

/** An item a landed commit names, with the lines its commits say they meet and the commits that name it. */
export interface Landed {
  readonly key: string;
  readonly meets: readonly number[];
  readonly shas: readonly string[];
}

/** What a session's Stop hook already asked about: each item it named, with the commits it had landed for it then. */
export type Asked = Readonly<Record<string, readonly string[]>>;

/** The keys landed commits name, with the lines their `Meets:` trailers name; the hub says which are the space's items. */
export function landedIn(commits: readonly LandedCommit[]): Landed[] {
  const key = /(?<![A-Za-z0-9_-])([A-Z][A-Z0-9]{1,11}-\d{1,9})(?![A-Za-z0-9_]|-\d)/g;
  const found = new Map<string, { meets: Set<number>; shas: Set<string> }>();
  const of = (k: string, sha: string): { meets: Set<number>; shas: Set<string> } => {
    const f = found.get(k) ?? found.set(k, { meets: new Set(), shas: new Set() }).get(k)!;
    f.shas.add(sha);
    return f;
  };
  for (const { sha, message } of commits) {
    for (const line of message.split('\n')) {
      const meets = /^meets:\s*(.*)$/i.exec(line.trim());
      if (meets) {
        for (const part of meets[1]!.split(/[\s,]+/)) {
          const one = /^#?([A-Za-z][A-Za-z0-9]*-\d+)#(\d{1,3})$/.exec(part);
          if (one && /^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/.test(one[1]!)) of(one[1]!, sha).meets.add(Number(one[2]));
        }
        continue;
      }
      for (const m of line.matchAll(key)) of(m[1]!, sha);
    }
  }
  return [...found].map(([k, f]) => ({ key: k, meets: [...f.meets].sort((a, b) => a - b), shas: [...f.shas].sort() }));
}

/** The landed items the session was not yet asked about: never named, or with a commit landed since it was. */
export function unasked(landed: readonly Landed[], asked: Asked): Landed[] {
  return landed.filter((l) => l.shas.some((sha) => !(asked[l.key] ?? []).includes(sha)));
}

/** What a session does on an item that answers for its open lines: a note, a tick, a question, or a person's task. */
const ANSWERS = ['note', 'tick', 'ask', 'task'] as const;

/** The item actions one transcript line holds: every vantage_item call, direct or through vantage_tool. */
type ItemAction = Readonly<Record<string, unknown>>;
function itemActions(line: string): ItemAction[] {
  let row: unknown;
  try {
    row = JSON.parse(line);
  } catch {
    return [];
  }
  const content = (row as { message?: { content?: unknown } } | null)?.message?.content;
  if (!Array.isArray(content)) return [];
  const out: ItemAction[] = [];
  for (const block of content as { type?: unknown; name?: unknown; input?: { tool?: unknown; arguments?: { actions?: unknown }; actions?: unknown } }[]) {
    if (block?.type !== 'tool_use' || typeof block.name !== 'string') continue;
    const actions = block.name.endsWith('vantage_item') ? block.input?.actions : block.name.endsWith('vantage_tool') && block.input?.tool === 'vantage_item' ? block.input.arguments?.actions : undefined;
    if (Array.isArray(actions)) out.push(...actions.filter((a): a is ItemAction => typeof a === 'object' && a !== null));
  }
  return out;
}

/**
 * The landed items the session already answered for since their latest
 * landing: after the last place its transcript shows one of their commits,
 * it noted, ticked, asked about, or filed a person's task on the item. Such
 * an item is not named again (VAN-5035).
 */
export function answeredIn(transcript: string, landed: readonly Landed[]): Set<string> {
  const lines = transcript.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  const out = new Set<string>();
  for (const l of landed) {
    const after = Math.max(...l.shas.map((sha) => transcript.lastIndexOf(sha.slice(0, 7))));
    if (after < 0) continue;
    for (let i = 0; i < lines.length; i++) {
      if (starts[i]! + lines[i]!.length < after) continue;
      if (itemActions(lines[i]!).some((a) => a['item'] === l.key && ANSWERS.some((k) => a[k] !== undefined))) {
        out.add(l.key);
        break;
      }
    }
  }
  return out;
}

/** What the session was asked once these items are named now. */
export function remember(asked: Asked, landed: readonly Landed[], named: readonly string[]): Asked {
  const out: Record<string, readonly string[]> = { ...asked };
  for (const l of landed) if (named.includes(l.key)) out[l.key] = [...new Set([...(asked[l.key] ?? []), ...l.shas])].sort();
  return out;
}

/** What the hub's card says of an item, as far as the hook reads it. */
export interface LandedCard {
  readonly key: string;
  /** Its kind's address, `<space>/<kind>`. */
  readonly kind: string;
  readonly title: string;
  readonly class: string;
  readonly criteria?: readonly { readonly n: number; readonly text: string; readonly tick: unknown }[];
}

/** Why the turn stops, and the items it names. */
export interface LandedStop {
  readonly reason: string;
  readonly named: readonly string[];
}

/** Why the turn stops and what it names, or nothing when every landed item is finished, not under way, or has no open line. */
export function landedReason(cards: readonly LandedCard[], landed: readonly Pick<Landed, 'key' | 'meets'>[], link: (key: string) => string): LandedStop | undefined {
  const open: string[] = [];
  const named: string[] = [];
  for (const c of cards) {
    if (c.class !== 'in-progress') continue;
    const met = new Set(landed.find((l) => l.key === c.key)?.meets ?? []);
    const lines = (c.criteria ?? []).filter((x) => !x.tick && !met.has(x.n));
    if (!lines.length) continue;
    open.push(`- [${c.key} (${c.title})](${link(c.key)}): ${lines.map((x) => `#${x.n} ${x.text}`).join('; ')}`);
    named.push(c.key);
  }
  if (!open.length) return undefined;
  const shown = open.slice(0, LANDED_MAX);
  const more = open.length > shown.length ? `\n- and ${open.length - shown.length} more` : '';
  return { reason: `This session landed commits for work that is still under way with lines of its Done when open:\n${shown.join('\n')}${more}\nFor each: tick what is met with its evidence (run a (live) line's check yourself), finish the item, or say in a note what is left and whose turn it is. Where a person must decide, ask them on the item; where a person must do a step, hand it to them as a step on the item (task), a card with no item of its own; a move only a person may make (an approval, a review) is never a step, since the item already waits on them; name it in your reply. Each is named once, and again only after a new commit for it lands.\n${REPLY_SHOWN}`, named: named.slice(0, LANDED_MAX) };
}

/** Reads the cards of the landed items and says why the turn stops, if it does. */
export async function landedCheck(rest: Rest, hub: string, workspace: string, landed: readonly Landed[]): Promise<LandedStop | undefined> {
  if (!landed.length) return undefined;
  const res = await rest('GET', `/items?keys=${encodeURIComponent(landed.map((l) => l.key).join(','))}`);
  const { items } = (await res.json()) as { items: { card?: LandedCard }[] };
  const base = hub.replace(/\/+$/, '');
  // Only the space's own work: a kind's address starts with its space's slug.
  const own = items.flatMap((x) => (x.card && x.card.kind.startsWith(`${workspace}/`) ? [x.card] : []));
  return landedReason(own, landed, (key) => `${base}/w/${workspace}/work/${key}`);
}
