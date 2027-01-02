/**
 * A person's comments as a list (VAN-5068): in the message that sent them,
 * in the tray before they go, over the page, and on the work they became.
 * Each has its number in its result's color, the name of the part it is on,
 * what the person wrote, what came of it, and a small picture of the part.
 * The color says whose move it is: blue moves without the person, red needs
 * them, green is done, and gray is answered.
 */
import { Fragment, useState, type MouseEvent, type ReactNode } from 'react';
import { COMMENTS_API, resultSays, slidePartName, type CommentItem, type PageComment, type PartAnchor, type Result, type SentComment } from '../../../../hub/src/page-comments/contract.ts';
import { ChatMarkdown } from '../../chat/markdown/chat-markdown.tsx';
import { Button, InlineButton } from '../../chat/ui/button.tsx';
import { cn } from '../../chat/ui/cn.ts';
import { CloseIcon } from '../../chat/ui/icons.tsx';
import { goTo, rowProps, sentKey, showChange, useLit } from './lit.ts';
import { pictureUrl, useOffer } from './model.ts';

const BADGE: Readonly<Record<Result, string>> = { open: 'bg-accent', changed: 'bg-ok-ink', answered: 'bg-muted', 'needs-you': 'bg-bad-ink' };
const CHIP: Readonly<Record<Result, string>> = { open: 'bg-accent-soft text-accent-ink', changed: 'bg-ok-bg text-ok-ink', answered: 'bg-hover text-muted', 'needs-you': 'bg-bad-bg text-bad-ink' };
const NUMBER = 'inline-grid h-[19px] min-w-[19px] shrink-0 place-items-center rounded-pill px-1 text-xs leading-none font-semibold text-panel tabular-nums';

/** A comment's number, in its result's color, or warm until it is sent. */
export function Num({ n, result, className }: { readonly n: number; readonly result?: Result | undefined; readonly className?: string }) {
  return <span className={cn(NUMBER, result ? BADGE[result] : 'bg-warn-ink', className)}>{n}</span>;
}

/** The part a comment is on, by name: a slide's part, a box or a line, or the words it quotes. */
export function PartName({ a }: { readonly a: PartAnchor }) {
  if (a.kind === 'passage')
    return (
      <span className="rounded-[3px] bg-accent-soft box-decoration-clone px-[3px] py-px text-ink" dir="auto">
        {a.text}
      </span>
    );
  const names = a.kind === 'box' ? (a.names.length ? a.names : a.ids) : [];
  const [kind, name] =
    a.kind === 'box'
      ? [names.length === 1 ? 'Box' : 'Boxes', names.join(' and ')]
      : a.kind === 'line'
        ? ['Line', `${a.from} to ${a.to}`]
        : a.kind === 'slide'
          ? ['', slidePartName(a)]
          : a.kind === 'picture'
            ? ['Picture', a.screen]
            : [a.kind === 'epic' && !a.alone ? 'Epic' : '', a.title];
  return (
    <>
      {kind ? `${kind} · ` : null}
      <b className="font-medium">{name}</b>
    </>
  );
}

/** What a run of comments sits under: a deck's slide, by number and title. */
export const groupOf = (a: PartAnchor): string | undefined => (a.kind === 'slide' ? `Slide ${a.slide + 1}${a.title ? `: ${a.title}` : ''}` : undefined);

/** The small picture of the part; nothing when the deck changed before it could be drawn. */
export function Crop({ c }: { readonly c: PageComment }) {
  const [gone, setGone] = useState(false);
  if (c.anchor.kind !== 'slide' || gone) return null;
  return <img src={`${COMMENTS_API}/${encodeURIComponent(c.id)}/crop`} alt="" width={66} onError={() => setGone(true)} className="block max-h-12 min-h-5 w-[66px] rounded-s border border-line2 bg-raise object-cover object-left-top" />;
}

/** A small picture the person added. */
export function Thumb({ p }: { readonly p: PageComment['pictures'][number] }) {
  return <img src={pictureUrl(p)} alt={p.name} className="block size-10 rounded-s border border-line object-cover" />;
}

/** More letters than this, or more lines, and the words fold to their first four lines. */
const LONG = { letters: 200, lines: 4 };

function Words({ text }: { readonly text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > LONG.letters || text.split('\n').length > LONG.lines;
  if (!text) return null;
  return (
    <>
      <p className={cn('m-0 mt-0.5 whitespace-pre-wrap wrap-anywhere', long && !all && 'line-clamp-4')} dir="auto">
        {text}
      </p>
      {long ? (
        <InlineButton tone="muted" className="mt-0.5 text-s" aria-expanded={all} onClick={() => setAll((was) => !was)}>
          {all ? 'Show less' : 'Show more'}
        </InlineButton>
      ) : null}
    </>
  );
}

/** The work a comment became, or would: each item with where it stands. */
function Items({ items }: { readonly items: readonly CommentItem[] }) {
  if (!items.length) return null;
  return (
    <ul className="m-0 mt-1.5 list-none divide-y divide-line2 rounded-m border border-line2 bg-raise px-[9px] py-[3px] text-s">
      {items.map((i, at) => (
        <li key={i.key ?? at} className="flex items-baseline gap-2 py-1">
          {i.url ? (
            <a href={i.url} className="min-w-0 flex-1 text-accent-ink! no-underline! hover:underline!">
              {i.title}
            </a>
          ) : (
            <span className="min-w-0 flex-1">{i.title}</span>
          )}
          <span className="shrink-0 whitespace-nowrap text-muted">{i.state}</span>
        </li>
      ))}
    </ul>
  );
}

/** What came of a sent comment: a word in its color, Sprout's answer or what the work waits on, the work itself, and the person's own move. */
export function Came({ c, id, page }: { readonly c: SentComment; readonly id: string; readonly page: string }) {
  const { press, busy, problem } = useOffer(c.id);
  const w = c.work;
  // Sprout changed the thing itself: what changed is the thing's own history, on the view the comment is on.
  const changed = c.result === 'changed' && !w && (c.anchor.kind === 'slide' || c.anchor.kind === 'box' || c.anchor.kind === 'line');
  const said = w ? (w.note ?? (w.offered ? c.answer : undefined)) : c.answer;
  return (
    <div className="min-w-0">
      <span className={cn('mt-[5px] inline-block rounded-s px-[7px] py-0.5 text-s', CHIP[c.result])}>{resultSays(c)}</span>
      {said ? (
        <div className="mt-[3px] wrap-anywhere">
          <ChatMarkdown text={said} />
        </div>
      ) : null}
      {changed ? (
        <InlineButton className="text-m font-normal text-accent-ink" onClick={() => showChange(id, page, c.anchor, c.createdAt)}>
          See what changed
        </InlineButton>
      ) : null}
      {w ? <Items items={w.items} /> : null}
      {w?.offered ? (
        <div className="mt-[7px] flex items-center gap-[7px]">
          <Button size="sm" disabled={busy} onClick={() => void press('start')}>
            Start
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Put this offer away" disabled={busy} onClick={() => void press('later')}>
            <CloseIcon />
          </Button>
        </div>
      ) : null}
      {w?.act ? (
        <div className="mt-[7px] flex">
          <Button size="sm" className="text-on-accent! no-underline!" render={<a href={w.act.href} {...(new URL(w.act.href, location.href).origin === location.origin ? {} : { target: '_blank', rel: 'noopener noreferrer' })} />}>
            {w.act.label}
          </Button>
        </div>
      ) : null}
      {problem ? (
        <p role="status" className="m-0 mt-1 text-s text-bad-ink">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** One comment. A press anywhere on it but its links and buttons goes to its part. */
export function CommentRow({ c, n, id, page, children }: { readonly c: PageComment | SentComment; readonly n: number; readonly id: string; readonly page: string; readonly children?: ReactNode }) {
  const on = useLit()?.key === id;
  const result = 'result' in c ? c.result : undefined;
  const pressed = (e: MouseEvent<HTMLDivElement>): void => {
    if ((e.target as Element).closest('a,button,textarea,input') || getSelection()?.isCollapsed === false) return;
    goTo(id, page, c.anchor);
  };
  const pictured = c.anchor.kind === 'slide';
  return (
    <div {...rowProps(id)} onClick={pressed} className={cn('grid cursor-pointer items-start gap-x-[9px] rounded-ml px-2 py-[9px] text-m hover:bg-hover', pictured ? 'grid-cols-[20px_minmax(0,1fr)_66px]' : 'grid-cols-[20px_minmax(0,1fr)]', on && 'bg-hover')}>
      <Num n={n} result={result} />
      <div className="min-w-0">
        <button type="button" aria-pressed={on} aria-label={`Comment ${n}: go to its part`} onClick={() => goTo(id, page, c.anchor)} className={cn('block max-w-full cursor-pointer border-0 bg-transparent p-0 text-start font-sans text-s text-muted focus-visible:outline-2 focus-visible:outline-accent', c.anchor.kind === 'passage' ? 'line-clamp-2' : 'truncate')}>
          <PartName a={c.anchor} />
        </button>
        <Words text={c.body} />
        {c.pictures.length ? (
          <div className="mt-1 flex gap-1">
            {c.pictures.map((p) => (
              <Thumb key={p.id} p={p} />
            ))}
          </div>
        ) : null}
        {'result' in c ? <Came c={c} id={id} page={page} /> : null}
        {children}
      </div>
      <Crop c={c} />
    </div>
  );
}

export interface Listed {
  readonly key: string;
  readonly n: number;
  readonly comment: PageComment | SentComment;
}
export const listed = (batch: string, comments: readonly SentComment[]): Listed[] => comments.map((c) => ({ key: sentKey(batch, c.n), n: c.n, comment: c }));

/** How many comments show before the rest fold. */
const FOLD = 6;

/** Comments in the order they were written, those on a deck under their slide's name. */
export function CommentRows({ rows, page, under }: { readonly rows: readonly Listed[]; readonly page: string; readonly under?: (r: Listed) => ReactNode }) {
  const [all, setAll] = useState(false);
  const lit = useLit()?.key;
  // One lit from the page shows, wherever in a long list it is.
  const open = all || rows.length <= FOLD || rows.slice(FOLD).some((r) => r.key === lit);
  const shown = open ? rows : rows.slice(0, FOLD);
  return (
    <>
      {shown.map((r, i) => {
        const group = groupOf(r.comment.anchor);
        const before = shown[i - 1];
        return (
          <Fragment key={r.key}>
            {group && group !== (before && groupOf(before.comment.anchor)) ? (
              <p className="m-0 px-2 pt-2 pb-0.5 text-m" dir="auto">
                {group}
              </p>
            ) : null}
            <CommentRow c={r.comment} n={r.n} id={r.key} page={page}>
              {under?.(r)}
            </CommentRow>
          </Fragment>
        );
      })}
      {open ? null : (
        <button type="button" onClick={() => setAll(true)} className="block w-full cursor-pointer rounded-ml border-0 bg-transparent py-2 ps-[37px] pe-2 text-start font-sans text-m text-accent-ink hover:bg-hover">
          Show {rows.length - FOLD} more
        </button>
      )}
    </>
  );
}
