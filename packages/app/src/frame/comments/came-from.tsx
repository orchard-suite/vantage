/**
 * On a work item's page, the reader's own comment it was filed for
 * (VAN-5068): its number, a link back to the part, what they wrote, and the
 * part's picture. Nobody else sees it: a comment is its person's own.
 */
import type { CommentShown } from '../../../../hub/src/page-comments/contract.ts';
import { goTo, partHref, sentKey } from './lit.ts';
import { Crop, Num, PartName } from './rows.tsx';

export function CameFrom({ f }: { readonly f: CommentShown }) {
  const { comment: c } = f;
  const where = c.anchor.kind === 'slide' ? `${f.title}, slide ${c.anchor.slide + 1}` : f.title;
  return (
    <section className="mt-4! mb-1" aria-label="Your comment">
      <p className="m-0 mb-1.5 text-s text-muted">Came from your comment</p>
      <div className="flex items-start gap-2.5 rounded-ml border border-line2 bg-raise p-2.5 text-m">
        <Num n={c.n} result={c.result} />
        <div className="min-w-0 flex-1">
          <a
            href={partHref(f.page, c.anchor)}
            className="text-accent-ink! no-underline! hover:underline!"
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              goTo(sentKey(f.batch, c.n), f.page, c.anchor);
            }}
          >
            {where}
          </a>
          <p className="m-0 line-clamp-2 text-s text-muted">
            <PartName a={c.anchor} />
          </p>
          {c.body ? (
            <p className="m-0 whitespace-pre-wrap wrap-anywhere" dir="auto">
              {c.body}
            </p>
          ) : null}
        </div>
        <Crop c={c} />
      </div>
    </section>
  );
}
