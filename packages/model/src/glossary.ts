/**
 * A glossary page as terms (VAN-3099). A doc view with `glossary:` makes
 * its page a glossary: each `##` heading is one term, its `{#anchor}`
 * (else a slug of its words) the term's id, the prose under it the
 * definition, and lines such as `Other names: CP, cost-plus pricing` its
 * fields. Read from the Markdown alone, in a browser too, with the same
 * anchors the page draws.
 */

/** One term of a glossary page. */
export interface GlossaryTerm {
  /** The heading's anchor: its `{#id}`, else a slug of its words. */
  readonly id: string;
  readonly name: string;
  /** Other names: aliases and abbreviations, as written. */
  readonly aliases: readonly string[];
  /** The prose under the heading that is not a field, as Markdown. */
  readonly definition: string;
  /** Who may change the term, as written: an address, or a name with one. */
  readonly steward?: string;
  /** Where the meaning comes from, as written: a record, a page, a link, or a person. */
  readonly source?: string;
  /** The status as written, such as `not yet defined`. */
  readonly status?: string;
  /** False when the status says the meaning is not settled; the definition is then what is known. */
  readonly defined: boolean;
  /** The 1-based line of its heading in the page. */
  readonly line: number;
}

/** The key a term link resolves through (VAN-0005): `term:` and the words as written. */
export const TERM_KEY = 'term:';

/** A term link's key: `term:cost-plus` for `[[term:Cost Plus]]`, the words lowered and joined by dashes. */
export function termKey(words: string): string {
  return `${TERM_KEY}${normalTerm(words).replace(/ /g, '-')}`;
}

/** Words as a term matches them: case, accents, and punctuation ignored. `Cost-Plus` and `cost plus` are one word. */
export function normalTerm(words: string): string {
  return words
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Whether a word names a term: its name, one of its other names, or its id. */
export function termMatches(t: Pick<GlossaryTerm, 'id' | 'name' | 'aliases'>, word: string): boolean {
  const w = normalTerm(word);
  return w !== '' && [t.name, t.id, ...t.aliases].some((n) => normalTerm(n) === w);
}

/** A status that says the meaning is not settled. */
const UNSETTLED = /\b(not\s+yet\s+defined|undefined|to\s+be\s+defined|tbd|open)\b/i;

const FIELDS: Readonly<Record<string, 'aliases' | 'steward' | 'source' | 'status'>> = {
  'other names': 'aliases',
  'other name': 'aliases',
  'also called': 'aliases',
  'also known as': 'aliases',
  aliases: 'aliases',
  alias: 'aliases',
  abbreviations: 'aliases',
  abbreviation: 'aliases',
  steward: 'steward',
  source: 'source',
  status: 'status',
};

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const ANCHOR = /\s*\{#([A-Za-z0-9][A-Za-z0-9_.:-]*)\}\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** The slug a heading's words take when it has no `{#anchor}`; the page draws the same one. */
export function headingSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
}

/** A heading's words as the page shows them: links to their words, emphasis and code marks gone. */
function headingWords(raw: string): string {
  return raw
    .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .trim();
}

/** A field line (`Steward: ada@example.com`, `- **Other names:** CP`), or undefined for prose. */
function fieldOf(line: string): { readonly field: 'aliases' | 'steward' | 'source' | 'status'; readonly value: string } | undefined {
  const bare = line.replace(/^\s*[-*+]\s+/, '').replace(/\*\*|__/g, '');
  const m = /^\s*([A-Za-z][A-Za-z ]{2,20}?)\s*:\s*(.*)$/.exec(bare);
  const field = m ? FIELDS[m[1]!.toLowerCase()] : undefined;
  return field ? { field, value: m![2]!.trim() } : undefined;
}

/** Other names as a list: split at commas and semicolons, code marks gone. */
function namesOf(value: string): string[] {
  return value
    .split(/[,;]/)
    .map((s) => s.replace(/`/g, '').trim())
    .filter(Boolean);
}

/** Every term of a glossary page, in order. A heading of any level takes an anchor, as the page draws it; each `##` is a term. */
export function parseGlossary(markdown: string): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  const taken = new Set<string>();
  let open: { id: string; name: string; line: number; prose: string[]; aliases: string[]; steward?: string; source?: string; status?: string } | undefined;
  let fenced = false;
  const close = (): void => {
    if (!open) return;
    const definition = open.prose.join('\n').trim();
    out.push({
      id: open.id,
      name: open.name,
      aliases: [...new Set(open.aliases)],
      definition,
      ...(open.steward ? { steward: open.steward } : {}),
      ...(open.source ? { source: open.source } : {}),
      ...(open.status ? { status: open.status } : {}),
      defined: !(open.status && UNSETTLED.test(open.status)),
      line: open.line,
    });
    open = undefined;
  };
  markdown.split(/\r?\n/).forEach((line, i) => {
    if (FENCE.test(line)) fenced = !fenced;
    const h = fenced ? undefined : HEADING.exec(line);
    if (h) {
      let text = h[2]!;
      const a = ANCHOR.exec(text);
      if (a) text = text.slice(0, a.index);
      const words = headingWords(text);
      let id = a?.[1] ?? headingSlug(words);
      for (let n = 2; taken.has(id); n++) id = `${a?.[1] ?? headingSlug(words)}-${n}`;
      taken.add(id);
      if (h[1]!.length <= 2) close();
      if (h[1]!.length === 2) {
        open = { id, name: words, line: i + 1, prose: [], aliases: [] };
        return;
      }
    }
    if (!open) return;
    const f = fenced ? undefined : fieldOf(line);
    if (!f) {
      open.prose.push(line);
      return;
    }
    if (f.field === 'aliases') open.aliases.push(...namesOf(f.value));
    else if (f.value) open[f.field] = f.value;
  });
  close();
  return out;
}

/** The address in a steward's words, lower case: `ada@example.com` of `Ada (ada@example.com)`; undefined when it names none. */
export function stewardAddress(steward: string | undefined): string | undefined {
  return steward ? /[^\s<>()@,;]+@[^\s<>()@,;]+\.[^\s<>()@,;]+/.exec(steward)?.[0].toLowerCase() : undefined;
}

/** Two terms on one page that one word names, and terms that say nothing: what the check warns about. */
export function glossaryProblems(terms: readonly GlossaryTerm[]): { readonly code: 'glossary-duplicate' | 'glossary-empty'; readonly message: string; readonly line: number }[] {
  const out: { code: 'glossary-duplicate' | 'glossary-empty'; message: string; line: number }[] = [];
  const seen = new Map<string, GlossaryTerm>();
  for (const t of terms) {
    for (const w of new Set([t.name, ...t.aliases].map(normalTerm).filter(Boolean))) {
      const first = seen.get(w);
      if (first && first !== t) out.push({ code: 'glossary-duplicate', message: `terms ${first.name} and ${t.name} both answer to "${w}"`, line: t.line });
      else seen.set(w, t);
    }
    if (!t.definition && t.defined) out.push({ code: 'glossary-empty', message: `term ${t.name} has no definition`, line: t.line });
  }
  return out;
}

/** The term keys a text's links name (`[[term:Cost Plus]]`, `[words](term:cost-plus)`), each once, in order of first mention. */
export function termKeysIn(...texts: readonly string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/\[\[term:([^\]|\n]+)(?:\|[^\]\n]*)?\]\]|\]\(term:([^)\s]+)\)/gi)) {
      let words = (m[1] ?? m[2] ?? '').trim();
      try {
        words = decodeURIComponent(words);
      } catch {
        // A link that is not percent-encoded is read as written.
      }
      if (words) out.add(termKey(words));
    }
  }
  return [...out];
}
