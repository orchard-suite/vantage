/**
 * The passages of a page that notes are on (VAN-3048), lit on its words,
 * each with a mark at its end that opens the note there.
 * A passage is looked for by the hub's own rule (locate.ts), in the words
 * the page draws; one the hub could not read and the page does not hold is
 * told as changed.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NoteRow } from '../../../../hub/src/web/notes-model.ts';
import { locate } from '../../../../hub/src/page-comments/locate.ts';
import { rangeWhere } from '../../chat/quote/text-selection.ts';
import { Popover, PopoverPopup, PopoverTrigger } from '../../chat/ui/popover.tsx';
import { Icon } from '../../kit/icon.tsx';
import { pageRoot } from '@orchard-suite/ui/sprout';
import { lit, useLit } from './lit.ts';
import { lightNamed, useLitPassage, usePageTick, useSpots } from './marks.tsx';
import { markSays, proposes, saidIn, SharedNote } from './shared-note.tsx';
import { SHARED_BODY, shown, useNotesHere, type SharedOn } from './shared.ts';

const bodyOf = (main: HTMLElement | null): HTMLElement | null => main?.querySelector<HTMLElement>(SHARED_BODY) ?? null;

interface PlacedNote {
  readonly key: string;
  readonly r: NoteRow;
  readonly range: Range;
}

/** The open notes whose words are on the page now. */
function usePlacedNotes(on: SharedOn, rows: readonly NoteRow[]): readonly PlacedNote[] {
  const tick = usePageTick(true);
  const { view } = shown.use();
  return useMemo(() => {
    const body = bodyOf(pageRoot());
    if (!body) return [];
    return rows.flatMap((r) => {
      const a = r.part?.on;
      if (a?.kind !== 'passage' || r.group !== 'open' || r.part?.place === 'changed' || (on.kind === 'document' && r.view !== view)) return [];
      const range = rangeWhere(body, (text) => locate(a, text));
      return range ? [{ key: r.id, r, range }] : [];
    });
    // tick redraws when the page's words change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on.kind, rows, view, tick]);
}

/** Whether the part a note is on is gone. Where the hub could not say, the page on screen does. */
export function goneHere(r: NoteRow, view: string | undefined): boolean {
  const a = r.part?.on;
  if (r.part?.place) return r.part.place === 'changed';
  const body = a?.kind === 'passage' && r.view === view ? bodyOf(pageRoot()) : null;
  return a?.kind === 'passage' && !!body?.textContent && !rangeWhere(body, (text) => locate(a, text));
}

const HIGHLIGHT = 'comment-shared';

/** How far under its mark a note opens, so the words it is on stay in sight. */
const UNDER = 20;

function Mark({ p, at, page }: { readonly p: PlacedNote; readonly at: { readonly x: number; readonly y: number }; readonly page: string }) {
  const [open, setOpen] = useState(false);
  const n = saidIn(p.r);
  const turn = (next: boolean): void => {
    lit.set(next ? { key: p.key, page } : null);
    setOpen(next);
  };
  const said = markSays(p.r);
  return (
    <Popover open={open} onOpenChange={turn}>
      <PopoverTrigger className="cmark" data-shared="" {...(proposes(p.r) ? { 'data-waits': '' } : {})} style={{ left: at.x, top: at.y }} aria-label={said} title={said}>
        <Icon name="chat" size={11} />
        {n > 1 ? n : null}
      </PopoverTrigger>
      {open ? (
        <PopoverPopup side="bottom" align="start" sideOffset={UNDER} width="lg" padding="compact" aria-label={said}>
          <div className="max-h-[min(60vh,520px)] overflow-y-auto">
            <SharedNote r={p.r} />
          </div>
        </PopoverPopup>
      ) : null}
    </Popover>
  );
}

/** Every shared passage of the page, lit and marked. */
export function SharedMarks({ on, page }: { readonly on: SharedOn; readonly page: string }) {
  const { rows } = useNotesHere();
  const placed = usePlacedNotes(on, rows);
  useEffect(() => lightNamed(HIGHLIGHT, placed.map((p) => p.range)), [placed]);
  const key = useLit()?.key;
  useLitPassage(key, placed.find((p) => p.key === key)?.range);
  const spots = useSpots(placed);
  return createPortal(
    placed.map((p) => {
      const at = spots.get(p.key);
      return at ? <Mark key={p.key} p={p} at={at} page={page} /> : null;
    }),
    document.body,
  );
}
