/**
 * The parts of an item's text a person reads, each as its own block: the
 * opening, and each paragraph and bullet of every section above the one
 * kept for the agent. Code, tables, pictures, and the checks nested under
 * a Done when line are the worker's, and no block. A block goes back into
 * the text where it stood, with its mark (`(picture)`) as it was.
 */

export interface Block {
  /** The block as it stands in the text, which a change swaps whole. */
  readonly raw: string;
  /** What stands before and after its words: a bullet, a mark. */
  readonly pre: string;
  readonly text: string;
  readonly post: string;
  /** The section it is in, in lower case; '' for the opening. */
  readonly section: string;
  /** Its place among the lines of a Done when list, from 1. */
  readonly line?: number | undefined;
}

const MARK = '\\((?:live|picture|parts)\\)';
const BEFORE = new RegExp(`^([-*] (?:\\[[ xX]\\] )?(?:${MARK}\\s*)?)`, 'i');
const AFTER = new RegExp(`(\\s*${MARK}[.:]?)$`, 'i');
/** Lines that are no prose: a table, a picture alone, markup, a rule. */
const NOT_WORDS = /^\s*(?:\||!\[[^\]]*\]\([^)]*\)\s*$|<|-{3,}\s*$)/;

function blockOf(lines: readonly string[], section: string, line?: number): Block {
  const raw = lines.join('\n');
  const pre = BEFORE.exec(raw)?.[1] ?? '';
  const post = pre ? (AFTER.exec(raw.slice(pre.length))?.[1] ?? '') : '';
  const words = raw.slice(pre.length, raw.length - post.length);
  return { raw, pre, text: pre ? words.replace(/\s+/g, ' ').trim() : words, post, section, ...(line === undefined ? {} : { line }) };
}

/** The blocks of a text a person reads, in order, down to the section named `agent`. */
export function personBlocks(body: string, agent: string): Block[] {
  const out: Block[] = [];
  let section = '';
  let fenced = false;
  let bullets = 0;
  let open: string[] | undefined;
  const close = (): void => {
    if (!open?.length) return;
    const bullet = /^[-*] /.test(open[0]!);
    if (bullet) bullets += 1;
    const b = blockOf(open, section, bullet && /^done when\b/.test(section) ? bullets : undefined);
    if (/[a-z]{2}/i.test(b.text)) out.push(b);
    open = undefined;
  };
  for (const l of body.split('\n')) {
    if (l.trimStart().startsWith('```')) {
      close();
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const head = /^#{1,6}\s+(.+?)\s*$/.exec(l);
    if (head) {
      close();
      if (/^#{1,2}\s/.test(l)) {
        section = head[1]!.toLowerCase();
        bullets = 0;
      }
      if (section === agent.toLowerCase()) break;
      continue;
    }
    if (!l.trim() || NOT_WORDS.test(l) || /^\s+(?:[-*]|\d+\.) /.test(l)) close();
    else if (/^(?:[-*]|\d+\.) /.test(l)) {
      close();
      open = [l];
    } else if (open) open.push(l);
    else if (!/^\s/.test(l)) open = [l];
  }
  close();
  return out;
}

/** A block with other words in the same place. */
export const withWords = (b: Block, text: string): string => `${b.pre}${text}${b.post}`;
