/**
 * A bundle's static site is searched in the browser (VAN-3089): the site
 * carries one index of its views, and the page matches the reader's words
 * against it with nothing sent anywhere. This is that index's shape and
 * the match, shared by the site's builder and its viewer.
 */

/** One view of one document: what a reader finds and where it opens, relative to the site's home. */
export interface SiteEntry {
  /** The view's title. */
  readonly title: string;
  /** The document and its workspace, as the reader sees them: `Shop / Guide Book`. */
  readonly under: string;
  /** `workspace/document#view`, relative to the site's home. */
  readonly href: string;
  /** Words to match beyond the title: a page's text, a picture's box names. */
  readonly text: string;
}

export interface SiteIndex {
  readonly entries: readonly SiteEntry[];
}

/** How much of a page's text the index carries, so the index stays small for a large site. */
export const SITE_TEXT_LIMIT = 4000;

/** The entries every word of the query is in, those with a word in the title first, at most `limit`. */
export function matchSite(index: SiteIndex, query: string, limit = 8): SiteEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { entry: SiteEntry; score: number; at: number }[] = [];
  index.entries.forEach((entry, at) => {
    const title = `${entry.title} ${entry.under}`.toLowerCase();
    const all = `${title} ${entry.text.toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) return;
    scored.push({ entry, score: words.filter((w) => title.includes(w)).length, at });
  });
  return scored.sort((a, b) => b.score - a.score || a.at - b.at).slice(0, limit).map((s) => s.entry);
}

/** A page's HTML as plain words for the index. */
export function plainText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
