/**
 * The things a read or a find says it read, read back from the lines they
 * answer: a read's head names each thing's link, and a find heads each
 * thing's matched lines with it. Sprout's conversation reads them to link
 * each thing an answer rests on (VANW-151), the way it reads what a change
 * made (change-lines.ts). The words are written here and read here, so the
 * two cannot drift apart.
 */

/** A thing read: its address, a record's or an item's title, and its page on the hub. */
export interface ReadThing {
  readonly address: string;
  readonly title?: string;
  readonly link: string;
}

/** The part of a read's head that links its thing: a record or an item as its titled link to copy whole, anything else's page once, unless its text already names it (VAN-0005). */
export function headLink(name: string | undefined, link: string | undefined, body: string): string {
  return name ? `  link ${name}` : link && !body.includes(link) ? `  url ${link}` : '';
}

/** The line a find heads a thing's matched lines with: its titled link, else its address and page. */
export function findHead(address: string, name: string | undefined, link: string): string {
  return name ?? `${address}  ${link}`;
}

/** How a read opens the line that titles the keys its text names (VAN-0005). */
const NAMES_OPEN = '--- names: ';
/** How a read opens the line that names the retired words its text uses. */
export const OLD_WORDS_OPEN = '--- old words here, ';
const CUT_OPEN = '--- stopped at the size limit';

/** The line under a read that titles the keys its text names, each a ready link. */
export function namesLine(named: readonly string[]): string {
  return named.length ? `${NAMES_OPEN}${named.join(', ')} ---` : '';
}

const READ_NOTE = new RegExp(`\\n*^(?:${[NAMES_OPEN, OLD_WORDS_OPEN, CUT_OPEN].map((o) => o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}).*---$`, 'gm');

/**
 * A text written back as it was read, without the lines the read added
 * under it: the names it titled, the retired words, the cut. They are the
 * hub's notes to the reader, never the thing's own text, so an agent that
 * reads a thing and writes it back changes nothing.
 */
export function withoutReadNotes(text: string): string {
  return text.replace(READ_NOTE, '');
}

const URL_PART = 'https?:\\/\\/[^)\\s]+';
const TITLED = `\\[(\\S+?)(?: \\((.*)\\))?\\]\\((${URL_PART})\\)`;
/** A read's head: `=== <address>[#part]  version <v> ... link [KEY (Title)](url)` or `... url <url>`. */
const READ_HEAD = new RegExp(`^=== (\\S+?)(?:#\\S*)?  version \\S+.*?  (?:link ${TITLED}|url (${URL_PART}))`);
const FIND_TITLED = new RegExp(`^${TITLED}$`);
const FIND_PLAIN = new RegExp(`^(\\S+)  (${URL_PART})$`);

const thing = (address: string, title: string | undefined, link: string): ReadThing => ({ address, link, ...(title?.trim() ? { title: title.trim() } : {}) });

/** Every thing a read's or a find's answer names as read, in order, once each. */
export function readThings(text: string): ReadThing[] {
  const out = new Map<string, ReadThing>();
  for (const line of text.split('\n')) {
    const head = READ_HEAD.exec(line);
    const titled = head ? undefined : FIND_TITLED.exec(line);
    const plain = head || titled ? undefined : FIND_PLAIN.exec(line);
    const t = head ? (head[4] ? thing(head[2] ?? head[1]!, head[3], head[4]) : thing(head[1]!, undefined, head[5]!)) : titled ? thing(titled[1]!, titled[2], titled[3]!) : plain ? thing(plain[1]!, undefined, plain[2]!) : undefined;
    if (t && !out.has(t.link)) out.set(t.link, t);
  }
  return [...out.values()];
}
