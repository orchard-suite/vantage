/**
 * The picture a workspace card shows of a document (VAN-3041): for a
 * diagram, its simplest picture view; for a deck, its first slide; for
 * pages, the first page's title and the opening of its prose. A card loads
 * it as an image, which fetches nothing more, so every picture it names by
 * address (VAN-3039) is carried inside.
 */
import { pageCard, THEMES } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { inlineFiles } from '../documents/files.ts';
import type { ArtifactRow, DocumentRow } from '../documents/repo.ts';

/** What a card reads of a view's stored entry. */
interface CardEntry {
  readonly svg: string;
  readonly title?: string;
  /** A deck's first slide alone. */
  readonly cover?: string;
  /** A page's HTML. */
  readonly doc?: { readonly html: string };
  /** Present on a deck: its stacked slides are never a card. */
  readonly deck?: unknown;
}

/** Whether a view's entry shows what a document of this form is about. */
function fits(form: DocumentRow['form'], e: CardEntry): boolean {
  if (form === 'deck') return e.cover !== undefined;
  if (form === 'pages') return e.doc !== undefined;
  return e.doc === undefined && e.cover === undefined;
}

/** The card's picture from the head's view artifacts, best first; undefined when none was drawn. */
export async function cardPicture(ctx: AppContext, doc: DocumentRow, rows: readonly ArtifactRow[]): Promise<string | Uint8Array | undefined> {
  let fallback: CardEntry | undefined;
  for (const row of rows) {
    const bytes = await ctx.blob.get(row.blob_key);
    if (!bytes) continue;
    // Renders from before entries were stored apart kept the SVG itself.
    if (row.kind !== 'view') return bytes;
    const entry = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(bytes)))) as CardEntry;
    // A deck drawn before covers were kept has only every slide stacked: never a card.
    if (entry.deck !== undefined && entry.cover === undefined) continue;
    if (fits(doc.form, entry)) return draw(ctx, doc.id, entry);
    fallback ??= entry;
  }
  return fallback ? draw(ctx, doc.id, fallback) : undefined;
}

async function draw(ctx: AppContext, documentId: string, entry: CardEntry): Promise<string> {
  if (entry.doc) return pageCard(entry.title ?? '', entry.doc.html, THEMES.light);
  return inlineFiles(ctx, documentId, entry.cover ?? entry.svg);
}
