/**
 * Comments everyone reads, kept on their part through edits (VAN-3048).
 * When one is written the hub reads the part as it stands; every save of
 * the thing then looks for it again. A part found keeps its comment, its
 * place brought up to date. A part that was there and is gone marks the
 * comment changed, which keeps the words it was on; it is looked for again
 * at each save after, so words put back take their comment back. A part the
 * hub never could read (what a page draws from elsewhere) says nothing.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { Logger } from '../log.ts';
import { readAttachments } from '../documents/assets.ts';
import { headVersion, type DocumentRow } from '../documents/repo.ts';
import { plainText } from '../decisions/lead.ts';
import type { DecisionRow } from '../decisions/repo.ts';
import type { ViewWords } from '../render/view-words.ts';
import type { CommentSubject } from '../comments.ts';
import type { PassageAnchor } from './contract.ts';
import { follow, locate, type PartWords, type SharedAnchor } from './locate.ts';

export type Place = 'found' | 'changed';

/** A comment's part as it is kept: null where the hub cannot read it. */
export interface Placed {
  readonly anchor: SharedAnchor;
  readonly place: Place | null;
}

interface Anchored {
  readonly id: string;
  readonly view_id: string | null;
  readonly anchor: SharedAnchor;
  readonly place: Place | null;
}

/** The views of a document that hold comments on parts of them. */
export async function commentedViews(db: Db, documentId: string): Promise<string[]> {
  return (await db.query<{ view_id: string }>('select distinct view_id from comments where document_id = $1 and anchor is not null and view_id is not null', [documentId])).map((r) => r.view_id);
}

async function followAll(db: Db, log: Logger, on: string, rows: readonly Anchored[], words: (c: Anchored) => PartWords | undefined): Promise<void> {
  const moved = rows.flatMap((c): (Placed & { readonly id: string })[] => {
    const now = words(c);
    const at = now && follow(c.anchor, now);
    if (at) return [{ id: c.id, anchor: at, place: 'found' }];
    return c.place === 'found' || !now ? [{ id: c.id, anchor: c.anchor, place: 'changed' }] : [];
  });
  if (!moved.length) return;
  await db.query('update comments c set anchor = m.anchor::jsonb, place = m.place from unnest($1::text[], $2::text[], $3::text[]) as m(id, anchor, place) where c.id = m.id', [moved.map((m) => m.id), moved.map((m) => JSON.stringify(m.anchor)), moved.map((m) => m.place)]);
  log.info('comments.followed', { on, comments: rows.length, changed: moved.filter((m) => m.place === 'changed').length });
}

/** Finds each comment's part again in the version a save writes. */
export async function followDocument(db: Db, log: Logger, documentId: string, words: ViewWords): Promise<void> {
  const rows = await db.query<Anchored>('select id, view_id, anchor, place from comments where document_id = $1 and anchor is not null', [documentId]);
  await followAll(db, log, `document:${documentId}`, rows, (c) => words[c.view_id ?? '']);
}

/** A record's words as its page shows them. */
function recordWords(r: Pick<DecisionRow, 'title' | 'context' | 'decision' | 'words' | 'design' | 'consequences' | 'alternatives' | 'position'>): PartWords {
  const parts = [r.title, r.context, ...r.words, r.decision, r.design, r.consequences, ...r.alternatives.flatMap((a) => [a.option, a.rejected]), r.position?.line ?? ''];
  return { kind: 'text', text: parts.map(plainText).join(' ') };
}

const recordNow = (db: Db, id: string): Promise<DecisionRow | undefined> => maybe<DecisionRow>(db, 'select * from decisions where id = $1', [id]);

/** Finds each comment's passage again in the record as a write left it. */
export async function followRecord(db: Db, log: Logger, decisionId: string): Promise<void> {
  const rows = await db.query<Anchored>('select id, view_id, anchor, place from comments where decision_id = $1 and anchor is not null', [decisionId]);
  const row = rows.length ? await recordNow(db, decisionId) : undefined;
  if (!row) return;
  const words = recordWords(row);
  await followAll(db, log, `decision:${decisionId}`, rows, () => words);
}

/** The words of one view of a document as it stands. */
async function viewNow(ctx: AppContext, documentId: string, view: string): Promise<PartWords | undefined> {
  const doc = await maybe<DocumentRow>(ctx.db, 'select * from documents where id = $1', [documentId]);
  const head = doc && (await headVersion(ctx.db, doc));
  if (!head) return undefined;
  const files = await readAttachments(ctx, head.org_id, head.attachments.filter((a) => /\.(md|html)$/i.test(a.path)));
  return (await ctx.render.run('viewWords', { yaml: head.yaml, imports: head.imports, files, views: [view] }))[view];
}

async function wordsNow(ctx: AppContext, on: CommentSubject, view: string | undefined): Promise<PartWords | undefined> {
  if (on.kind === 'document') return view === undefined ? undefined : viewNow(ctx, on.id, view);
  const row = await recordNow(ctx.db, on.id);
  return row && recordWords(row);
}

/** A new comment's part, as the thing holds it now. */
export async function placeComment(ctx: AppContext, on: CommentSubject, view: string | undefined, anchor: SharedAnchor): Promise<Placed> {
  const now = await wordsNow(ctx, on, view);
  const at = now && follow(anchor, now);
  return at ? { anchor: at, place: 'found' } : { anchor, place: null };
}

/** The passage an agent quotes, which must stand in the thing exactly once: it read the words, so one that is not there is a mistake to name. */
export async function placeQuote(ctx: AppContext, on: CommentSubject, view: string | undefined, quote: string): Promise<Placed> {
  const now = await wordsNow(ctx, on, view);
  if (now?.kind !== 'text') throw badRequest(on.kind === 'document' ? 'quote is for a page: name the view of a page in view; a comment on boxes names them in targets' : 'the record has no words to quote');
  const q: PassageAnchor = { kind: 'passage', text: quote, start: 0, end: quote.length, prefix: '', suffix: '' };
  const first = locate(q, now.text), last = locate({ ...q, start: Number.MAX_SAFE_INTEGER }, now.text);
  if (!first || !last) throw badRequest('quote is not in the text as it reads now; quote its words as the page shows them');
  if (first.start !== last.start) throw badRequest('quote stands in more than one place; quote more of the words around it');
  return { anchor: follow({ ...q, start: first.start }, now)!, place: 'found' };
}
