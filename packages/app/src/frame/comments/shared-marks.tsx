/**
 * The passages of a page that comments everyone reads are on (VAN-3048),
 * lit on its words, each with a mark at its end that opens the thread there.
 * A passage is looked for by the hub's own rule (locate.ts), in the words
 * the page draws; one the hub could not read and the page does not hold is
 * told as changed.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { locate } from '../../../../hub/src/page-comments/locate.ts';
import { rangeWhere } from '../../chat/quote/text-selection.ts';
import { Popover, PopoverPopup, PopoverTrigger } from '../../chat/ui/popover.tsx';
import { Icon } from '../../kit/icon.tsx';
import { pageRoot } from '../page-acts.ts';
import { lit, useLit } from './lit.ts';
import { lightNamed, useLitPassage, usePageTick, useSpots } from './marks.tsx';
import { SHARED_BODY, useShared, useShown, type SharedOn, type SharedThread } from './shared.ts';
import { Thread } from './thread.tsx';

const bodyOf = (main: HTMLElement | null): HTMLElement | null => main?.querySelector<HTMLElement>(SHARED_BODY) ?? null;

interface PlacedThread {
  readonly key: string;
  readonly t: SharedThread;
  readonly range: Range;
}

/** The open threads whose words are on the page now. */
function usePlacedThreads(on: SharedOn, threads: readonly SharedThread[]): readonly PlacedThread[] {
  const tick = usePageTick(true);
  const { view } = useShown();
  return useMemo(() => {
    const body = bodyOf(pageRoot());
    if (!body) return [];
    return threads.flatMap((t) => {
      const a = t.root.anchor;
      if (a?.kind !== 'passage' || t.root.resolvedAt || t.root.place === 'changed' || (on.kind === 'document' && t.root.view !== view)) return [];
      const range = rangeWhere(body, (text) => locate(a, text));
      return range ? [{ key: t.root.id, t, range }] : [];
    });
    // tick redraws when the page's words change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on.kind, threads, view, tick]);
}

/** The threads the page draws but does not hold the words of: the hub could not say, so the page does. */
export function goneHere(t: SharedThread, view: string | undefined): boolean {
  const a = t.root.anchor;
  if (t.root.place) return t.root.place === 'changed';
  const body = a?.kind === 'passage' && (t.root.view ?? undefined) === view ? bodyOf(pageRoot()) : null;
  return a?.kind === 'passage' && !!body?.textContent && !rangeWhere(body, (text) => locate(a, text));
}

const HIGHLIGHT = 'comment-shared';

function Mark({ on, p, at, canEdit, page }: { readonly on: SharedOn; readonly p: PlacedThread; readonly at: { readonly x: number; readonly y: number }; readonly canEdit: boolean; readonly page: string }) {
  const [open, setOpen] = useState(false);
  const n = 1 + p.t.replies.length;
  const waits = [p.t.root, ...p.t.replies].some((c) => c.edit?.state === 'open');
  const turn = (next: boolean): void => {
    lit.set(next ? { key: p.key, page } : null);
    setOpen(next);
  };
  const said = `${n === 1 ? 'Comment' : `${n} comments`} from ${p.t.root.authorLabel ?? 'someone'}${waits ? ', with a proposed edit' : ''}`;
  return (
    <Popover open={open} onOpenChange={turn}>
      <PopoverTrigger className="cmark" data-shared="" {...(waits ? { 'data-waits': '' } : {})} style={{ left: at.x, top: at.y }} aria-label={said} title={said}>
        <Icon name="chat" size={11} />
        {n > 1 ? n : null}
      </PopoverTrigger>
      {open ? (
        <PopoverPopup side="bottom" align="end" width="lg" padding="compact" aria-label={said}>
          <div className="max-h-[min(60vh,520px)] overflow-y-auto">
            <Thread on={on} t={p.t} canEdit={canEdit} />
          </div>
        </PopoverPopup>
      ) : null}
    </Popover>
  );
}

/** Every shared passage of the page, lit and marked. */
export function SharedMarks({ on, page }: { readonly on: SharedOn; readonly page: string }) {
  const { threads, canEdit } = useShared(on);
  const placed = usePlacedThreads(on, threads);
  useEffect(() => lightNamed(HIGHLIGHT, placed.map((p) => p.range)), [placed]);
  const key = useLit()?.key;
  useLitPassage(key, placed.find((p) => p.key === key)?.range);
  const spots = useSpots(placed);
  return createPortal(
    placed.map((p) => {
      const at = spots.get(p.key);
      return at ? <Mark key={p.key} on={on} p={p} at={at} canEdit={canEdit} page={page} /> : null;
    }),
    document.body,
  );
}
