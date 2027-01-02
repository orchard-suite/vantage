/**
 * An item's text at the door (VAN-0014 point 5): what an agent wrote above
 * the section for the agent is read by the cold reader before it is saved,
 * as one telling. Only the words the write brings are judged and said
 * again; the lines it leaves as they were stand beside them.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { personBlocks, withWords, type Block } from './body-blocks.ts';
import { writingSetting } from './settings.ts';
import { plainAtDoor } from './words-door.ts';
import type { Piece } from './words-judge.ts';

/** The longest one block may grow to when the hub says it again. */
const BLOCK_MAX = 900;
const LINE_MAX = 240;

export interface PlainBody {
  /** Each block the hub said again: as it stood, and as it reads now. */
  readonly swaps: readonly { readonly old: string; readonly new: string }[];
  readonly was: Readonly<Record<string, string>>;
  readonly said: string;
}

const NOTHING: PlainBody = { swaps: [], was: {}, said: '' };

const isOf = (b: Block): string => (b.line !== undefined ? `Done when, line ${b.line}` : !b.section ? 'What it is' : `${b.section[0]!.toUpperCase()}${b.section.slice(1)}`);

/** Reads an item's new text. `before` is the text it had; `place` tells two texts of one write apart. Throws the words' refusal the first time they stop the reader. */
export async function plainBody(ctx: AppContext, p: Principal, body: string, at: { readonly before?: string | undefined; readonly title?: string | undefined; readonly itemId?: string | undefined; readonly place?: string | undefined } = {}): Promise<PlainBody> {
  if (!isAgent(p) || p.mirror || p.module || !body.trim()) return NOTHING;
  const agent = (await writingSetting(ctx.db, p.orgId)).sections.agent;
  const old = new Set(at.before ? personBlocks(at.before, agent).map((b) => b.raw) : []);
  const blocks = personBlocks(body, agent).filter((b) => body.indexOf(b.raw) === body.lastIndexOf(b.raw));
  const fresh = blocks.filter((b) => !old.has(b.raw));
  if (!fresh.length) return NOTHING;
  const pieces = fresh.map((b, i): Piece => ({ at: `text.${i}`, is: isOf(b), text: b.text, max: Math.max(b.text.length, b.pre ? LINE_MAX : BLOCK_MAX), ...(b.pre ? {} : { lines: true as const }) }));
  const plain = await plainAtDoor(ctx, p, {
    what: 'telling',
    place: at.place ?? 'write',
    ...(at.itemId ? { itemId: at.itemId } : {}),
    ...(at.title ? { on: at.title } : {}),
    pieces,
    beside: blocks.filter((b) => old.has(b.raw)).map((b) => `${isOf(b)}: ${b.text}`),
  });
  if (!plain?.now.size) return { ...NOTHING, said: plain?.said ?? '' };
  return { swaps: fresh.flatMap((b, i) => (plain.now.has(`text.${i}`) ? [{ old: b.raw, new: withWords(b, plain.now.get(`text.${i}`)!) }] : [])), was: plain.was, said: plain.said };
}

/** A text with each swapped block in its place. */
export const withSwaps = (body: string, swaps: PlainBody['swaps']): string => swaps.reduce((t, s) => t.replace(s.old, () => s.new), body);
