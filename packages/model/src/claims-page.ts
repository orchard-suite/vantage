/**
 * A document that holds claims and draws nothing of its own reads as one
 * page: each claim a heading, and under it what it rests on (VAN-3221).
 * The viewer, an export, and a publication draw it as they draw any page.
 */
import type { Document } from './schema.ts';
import type { Claim, SupportLine } from './schema-support.ts';

/** The id of the page a document of claims reads as. */
export const CLAIMS_PAGE = 'claims';

const LEAF_WORDS = { axiom: 'Axiom', observation: 'Anyone could see it', assumption: 'Assumed' } as const;

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const literal = (s: string): string => s.replace(/([\\`*_[\]<>#|])/g, '\\$1').replace(/\s+/g, ' ');

const sourceOf = (from: string): string => (/^https:\/\//.test(from) ? `<${from}>` : `\`${from}\``);

/** One line as the page says it: its kind, its words, and where they are from. */
function lineText(l: SupportLine): string {
  const by = [l.by ? literal(l.by) : '', l.field ? literal(l.field) : '', l.read ? `read ${l.read}` : ''].filter(Boolean).join(', ');
  const words = l.quote ? `"${literal(l.quote)}"` : l.says ? literal(l.says) : '';
  const said = l.quote && l.says ? `${words} ${literal(l.says)}` : words;
  return `- **${l.leaf ? LEAF_WORDS[l.leaf] : upper(l.kind!)}.** ${[said, l.from ? sourceOf(l.from) : '', by ? `(${by})` : ''].filter(Boolean).join(' ')}`;
}

/** The claims as Markdown: a heading each, by its id, with what it rests on. */
export function claimsMarkdown(claims: readonly Claim[]): string {
  return claims.map((c) => [`## ${literal(c.says)} {#${c.id}}`, '', 'It rests on:', '', ...c.rests_on.map(lineText)].join('\n')).join('\n\n');
}

/** The document with its claims as a page, when it has claims and no view. */
export function withClaimsPage(doc: Document): Document {
  if (!doc.claims?.length || doc.views.length) return doc;
  return { ...doc, views: [{ kind: 'doc', id: CLAIMS_PAGE, title: doc.title ?? 'Claims', text: claimsMarkdown(doc.claims) }] };
}
