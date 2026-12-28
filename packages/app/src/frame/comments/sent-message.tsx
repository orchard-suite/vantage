/**
 * The message that handed Sprout a page's comments, drawn as the comments
 * themselves (VAN-5068): the thing they are on, how many stand where, and a
 * row for each, which changes in place from sent to done. The words Sprout
 * reads are never shown. And a comment as Sprout cites it in a reply: its
 * number, in the same color, which goes to the same part.
 */
import { batchTally, type CommentsRef } from '../../../../hub/src/page-comments/contract.ts';
import { Icon } from '../../kit/icon.tsx';
import { goTo, sentKey } from './lit.ts';
import { useSentBatch } from './model.ts';
import { CommentRows, listed, Num } from './rows.tsx';

export function SentComments({ of }: { readonly of: CommentsRef }) {
  const b = useSentBatch(of.batch);
  const deck = b?.comments.some((c) => c.anchor.kind === 'slide');
  const drawn = b?.comments.some((c) => c.anchor.kind === 'box' || c.anchor.kind === 'line');
  return (
    <div data-sent-comments={of.batch}>
      <div className="flex items-center gap-[9px] px-2 pt-[7px] pb-[9px]">
        <span className="grid size-7 shrink-0 place-items-center rounded-m border border-line2 bg-raise text-muted">
          <Icon name={deck ? 'deck' : drawn ? 'diagram' : 'page'} size={15} />
        </span>
        <span className="min-w-0">
          <a href={of.page} className="block truncate font-semibold text-accent-ink! no-underline! hover:underline!" dir="auto">
            {of.title}
          </a>
          <small className="block text-s text-muted">{b ? batchTally(b.comments) : of.count === 1 ? 'A comment' : `${of.count} comments`}</small>
        </span>
      </div>
      {b?.note ? (
        <p className="m-0 px-2 pb-2 whitespace-pre-wrap wrap-anywhere" dir="auto">
          {b.note}
        </p>
      ) : null}
      {b ? <CommentRows rows={listed(b.id, b.comments)} page={b.page} /> : null}
    </div>
  );
}

/** A comment cited in a reply. */
export function CommentCite({ batch, n }: { readonly batch: string; readonly n: number }) {
  const b = useSentBatch(batch);
  const c = b?.comments.find((x) => x.n === n);
  if (!b || !c) return <Num n={n} result="open" className="me-[3px] align-[1px]" />;
  return (
    <button type="button" aria-label={`Comment ${n}: go to its part`} data-markdown-copy={String(n)} onClick={() => goTo(sentKey(b.id, n), b.page, c.anchor)} className="me-[3px] inline cursor-pointer rounded-pill border-0 bg-transparent p-0 align-[1px] font-sans focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
      <Num n={n} result={c.result} />
    </button>
  );
}
