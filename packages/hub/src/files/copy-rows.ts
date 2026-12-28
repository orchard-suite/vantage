/**
 * The files a person made from a page or a deck here (VAN-5028): which
 * version each was made of, and whether it still matches. A deck's
 * PowerPoint copy is updated in place (copies.ts); a Word file or a PDF is
 * a copy as it was. Only the person who made one sees it.
 */
import { ulid } from '../decisions/ulid.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import type { Principal } from '../auth/principal.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { headVersion, versionsById } from '../documents/repo.ts';
import { loadStored } from '../documents/model.ts';
import { readAttachments } from '../documents/assets.ts';
import { KEPT, keptFile, type KeptRow } from './kept.ts';
import { officeKind, type CopiesHere, type FileRow } from './file-model.ts';
import { changedLines } from './cells.ts';

export interface CopyRow extends KeptRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly document_id: string;
  readonly made_of: string;
  readonly stamp: string;
  /** The store's own version of the file the last save left; none until the worker read it. */
  readonly version_id: string | null;
  readonly saved_at: Date;
  readonly keep: boolean;
  readonly state: 'here' | 'changed' | 'gone';
  readonly changed_at: Date | null;
  readonly asked_at: Date | null;
  readonly asked_over: boolean;
  readonly why: string | null;
  readonly tries: number;
}

/** A copy with its file as the hub knows it; a file it no longer knows keeps the copy's row, as gone. */
export const COPY = `c.id, c.org_id, c.user_id, c.document_id, c.made_of, c.stamp, c.version_id, c.saved_at, c.keep, c.state, c.changed_at, c.asked_at, c.asked_over, c.why, c.tries, ${KEPT.replace('f.file_id', 'c.file_id').replace('f.name', 'coalesce(f.name, c.name) as name').replace('f.home', "coalesce(f.home, 'onedrive') as home").replace('f.place', "coalesce(f.place, 'Your OneDrive') as place").replace('f.folder', "coalesce(f.folder, '') as folder")}`;
export const COPIES = 'file_copies c left join person_files f on f.user_id = c.user_id and f.file_id = c.file_id';

/** Keeps that a file was made from a document's version. */
export async function keepCopy(db: Db, p: Principal, c: { readonly documentId: string; readonly version: string; readonly file: FileRow }): Promise<void> {
  await db.query('insert into file_copies (id, org_id, user_id, document_id, file_id, name, made_of, stamp) values ($1, $2, $3, $4, $5, $6, $7, $8)', [`fcp_${ulid().toLowerCase()}`, p.orgId, p.userId, c.documentId, c.file.id, c.file.name, c.version, c.file.version]);
  // The worker reads which of the store's versions it is, so a change made there is told from the store's own notes.
  db.tell(WORK_CHANNEL, 'drive');
}

/** A slide of a deck's text and the files it names, as one mark: two decks are compared slide by slide. */
function slideMarks(text: string, files: ReadonlyMap<string, string>): string[] {
  const slides: string[][] = [];
  let fenced = false;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^(```|~~~)/.test(line.trim())) fenced = !fenced;
    if (!fenced && /^##\s/.test(line)) slides.push([]);
    slides.at(-1)?.push(line.trimEnd());
  }
  return slides.map((lines) => {
    const said = lines.filter(Boolean).join(' / ');
    // A slide drawn from a file of its own changed when that file did.
    return [said, ...[...files].filter(([path]) => said.includes(path.slice(path.lastIndexOf('/') + 1))).map(([, hash]) => hash)].join(' | ');
  });
}

/** What a version's deck is drawn from: its own settings, its slides, and every file it carries. */
async function deckOf(ctx: AppContext, v: VersionRow): Promise<{ readonly slides: string[]; readonly look: string } | undefined> {
  const { model } = loadStored(v.yaml, v.imports);
  const deck = model?.views.find((x) => x.kind === 'deck');
  if (!model || !deck || deck.kind !== 'deck') return undefined;
  const page = v.attachments.filter((a) => a.path === deck.file);
  const bytes = deck.text === undefined && page.length ? (await readAttachments(ctx, v.org_id, page))[page[0]!.path] : undefined;
  const text = deck.text ?? (bytes ? new TextDecoder().decode(bytes) : '');
  const files = new Map(v.attachments.filter((a) => !/\.md$/i.test(a.path)).map((a) => [a.path, a.hash]));
  const { text: _, ...look } = deck;
  return { slides: slideMarks(text, files), look: JSON.stringify([look, [...files].sort()]) };
}

/** What moved in a deck between two of its versions: nothing its slides show, or how many slides, when that can be counted. */
export async function deckMoved(ctx: AppContext, was: VersionRow | undefined, now: VersionRow): Promise<{ readonly moved: false } | { readonly moved: true; readonly slides?: number }> {
  if (was?.id === now.id) return { moved: false };
  const [a, b] = await Promise.all([was ? deckOf(ctx, was) : undefined, deckOf(ctx, now)]);
  if (!a || !b) return { moved: true };
  const slides = changedLines(a.slides.join('\n'), b.slides.join('\n'));
  return slides ? { moved: true, slides } : a.look === b.look ? { moved: false } : { moved: true };
}

/** What a document's page says of the files its reader made from it: a deck's newest PowerPoint copy, or a page's newest file. */
export async function copiesHere(ctx: AppContext, p: Principal, doc: DocumentRow): Promise<CopiesHere> {
  if (p.viewAs) return {};
  const rows = await ctx.db.query<CopyRow>(`select ${COPY} from ${COPIES} where c.document_id = $1 and c.user_id = $2 order by c.saved_at desc limit 20`, [doc.id, p.userId]);
  const deck = rows.find((r) => officeKind(r.name) === 'powerpoint');
  if (!deck) {
    const r = rows.find((x) => x.state !== 'gone');
    return r ? { file: { file: keptFile(r), savedAt: new Date(r.saved_at).toISOString() } } : {};
  }
  const file = keptFile(deck);
  const base = { id: deck.id, file, savedAt: new Date(deck.saved_at).toISOString(), keep: deck.keep, ...(deck.asked_at ? { updating: true as const } : {}), ...(deck.why ? { why: deck.why } : {}) };
  if (deck.state === 'gone') return { deck: { ...base, state: 'gone' } };
  if (deck.state === 'changed') {
    const at = deck.changed_at ?? deck.modified_at;
    return { deck: { ...base, state: 'changed', ...(at ? { changedAt: new Date(at).toISOString() } : {}) } };
  }
  const head = await headVersion(ctx.db, doc);
  if (!head || head.id === deck.made_of) return { deck: { ...base, state: 'matches' } };
  const m = await deckMoved(ctx, (await versionsById(ctx.db, [deck.made_of])).get(deck.made_of), head);
  return { deck: m.moved ? { ...base, state: 'behind', ...(m.slides ? { slides: m.slides } : {}), changedAt: new Date(head.created_at).toISOString() } : { ...base, state: 'matches' } };
}
