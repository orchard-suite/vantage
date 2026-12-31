/**
 * Comments on a document's picture (VAN-5068 point 2): the viewer tells the
 * app which box or line is selected, or which part of a slide was picked in comment
 * mode, and the app shows the same Comment bar and card the page's text
 * has. The reader's comments go back to the viewer as numbered marks, and
 * a mark opens its comment here. The threads everyone reads (VAN-3048) are
 * marked and opened the same way.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { anchorLabel, type BoxAnchor, type LineAnchor, type SlideAnchor } from '../../../../hub/src/page-comments/contract.ts';
import type { CiteHost, CiteMark, SlidePick } from '../../../../viewer/src/cite.ts';
import { Button } from '../../chat/ui/button.tsx';
import { cn } from '../../chat/ui/cn.ts';
import { LAYER, SURFACE } from '../../chat/ui/layers.ts';
import { Icon } from '../../kit/icon.tsx';
import { pageKey, type Fetched } from '../../lib/api.ts';
import { here } from '../../lib/router.ts';
import { CommentCard, Crops, SlidePartHead, type Everyone } from './comment-card.tsx';
import { lightRow, lit, useLit } from './lit.ts';
import { SentView, type Placed } from './marks.tsx';
import { Crop } from './rows.tsx';
import { documentOn, useShared, type SharedThread } from './shared.ts';
import { Thread } from './thread.tsx';
import { bare, newCommentId, useCommentLayer, useComments } from './model.ts';

type Held = { readonly kind: 'bar' | 'card'; readonly anchor: BoxAnchor | LineAnchor | SlideAnchor; readonly rect: DOMRect; /** The parts of a slide being picked, which picks on while the card is open. */ readonly pick?: SlidePick } | { readonly kind: 'mark'; readonly key: string; readonly rect: DOMRect };

/** Where a floating card sits: under the part, else over it; at the screen's foot for a part too tall for either. */
function spot(r: DOMRect, most: number, tall: number): { left: number; top: number } {
  const width = Math.min(most, innerWidth - 16);
  const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), innerWidth - width - 8);
  const top = r.bottom + 8 + tall <= innerHeight ? r.bottom + 8 : r.top - tall - 8 >= 8 ? r.top - tall - 8 : Math.max(8, innerHeight - tall - 8);
  return { left, top };
}

/** The open threads on a box, a line, or a slide, as marks for the viewer; a changed one is in the list alone. */
const sharedMarks = (threads: readonly SharedThread[]): CiteMark[] =>
  threads.flatMap(({ root, replies }) => {
    const a = root.anchor;
    return !a || a.kind === 'passage' || root.resolvedAt || root.place === 'changed' ? [] : [{ key: root.id, n: 1 + replies.length, anchor: a, shared: `Comment from ${root.authorLabel ?? 'someone'}` }];
  });

/** The host the viewer is mounted with, and what to draw over the picture. */
export function useDiagramCite(file: string): { readonly host: CiteHost; readonly marks: readonly CiteMark[]; readonly lit: string | undefined; readonly overlay: React.ReactNode } {
  const page = bare(here());
  const layer = useCommentLayer(page);
  const comments = useComments();
  const on = useMemo(() => documentOn(file), [file]);
  const shared = useShared(on);
  const client = useQueryClient();
  const [held, setHeld] = useState<Held | null>(null);
  const setter = useRef(setHeld);
  setter.current = setHeld;

  const host = useMemo<CiteHost>(
    () => ({
      selected: (s) => setter.current((h) => (h?.kind === 'card' || h?.kind === 'mark' ? h : s ? { kind: 'bar', anchor: s.anchor, rect: s.rect } : null)),
      // The card stays where it opened while more parts are picked, with the words already in it.
      picked: (pick) => setter.current((h) => ({ kind: 'card', anchor: pick.anchor, rect: h?.kind === 'card' && h.pick ? h.rect : pick.rect, pick })),
      ended: () => setter.current((h) => (h?.kind === 'card' && h.pick ? null : h)),
      open: (key, rect) => {
        const on = bare(here());
        // Its row is in sight in the conversation: the press lights it there. Else the comment opens here.
        if (lightRow(key, on)) return;
        lit.set({ key, page: on });
        setter.current({ kind: 'mark', key, rect });
      },
    }),
    [],
  );

  const placed = useMemo<readonly Placed[]>(
    () => [
      ...layer.drafts.map((c, i): Placed => ({ key: c.id, n: i + 1, comment: c, range: null })),
      ...layer.sent.flatMap((b) => b.comments.map((c): Placed => ({ key: `${b.id}:${c.n}`, n: c.n, comment: c, batch: b, range: null }))),
    ],
    [layer],
  );
  const marks = useMemo<readonly CiteMark[]>(() => [...sharedMarks(shared.threads), ...placed.flatMap((p) => (p.comment.anchor.kind === 'passage' || p.comment.anchor.kind === 'picture' || p.comment.anchor.kind === 'epic' ? [] : [{ key: p.key, n: p.n, anchor: p.comment.anchor, result: p.batch && 'result' in p.comment ? p.comment.result : undefined }]))], [placed, shared.threads]);

  const now = useLit();
  const litHere = now?.page === page ? now.key : undefined;

  // C comments on the selected box or line, ahead of the app's own C.
  useEffect(() => {
    if (held?.kind !== 'bar') return;
    const key = (e: KeyboardEvent): void => {
      const t = e.target;
      if (e.key !== 'c' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setHeld({ ...held, kind: 'card' });
    };
    document.addEventListener('keydown', key, { capture: true });
    return () => document.removeEventListener('keydown', key, { capture: true });
  }, [held]);

  const title = (): string => {
    const f = client.getQueryData<Fetched>(pageKey(here()));
    return f?.kind === 'page' ? f.model.title : file;
  };
  const close = (): void => {
    if (held?.kind === 'card') held.pick?.end();
    if (held?.kind === 'mark') lit.set(null);
    setHeld(null);
  };
  let body: React.ReactNode = null;
  let width = 384;
  const everyone = (part: Everyone['part'], posted: () => void): Everyone => ({ on, part, posted });
  if (held?.kind === 'bar') {
    width = 120;
    body = (
      <Button type="button" size="sm" variant="ghost" aria-label={`Comment on ${held.anchor.kind === 'line' ? 'the selected line' : 'the selected box'}, C`} title="Comment  C" onClick={() => setHeld({ ...held, kind: 'card' })}>
        <Icon name="pen" size={14} />
        Comment
      </Button>
    );
  } else if (held?.kind === 'card') {
    const anchor = held.anchor;
    const head = anchor.kind === 'slide' ? <SlidePartHead a={anchor}>{held.pick ? <Crops of={held.pick.crops} /> : null}</SlidePartHead> : undefined;
    body = <CommentCard quote={anchorLabel(anchor)} head={head} everyone={everyone({ view: anchor.view, anchor }, close)} onCancel={close} onSave={(w) => (void comments.save(newCommentId(), { page, title: title(), address: file, anchor, body: w.body, pictures: w.pictures }), close())} />;
  } else if (held?.kind === 'mark') {
    const p = placed.find((x) => x.key === held.key);
    const t = shared.threads.find((x) => x.root.id === held.key);
    if (t)
      body = (
        <div className="max-h-[min(60vh,520px)] overflow-y-auto p-1.5">
          <Thread on={on} t={t} canEdit={shared.canEdit} />
        </div>
      );
    else if (p?.batch) body = <SentView p={p} />;
    else if (p) {
      const c = p.comment;
      body = (
        <CommentCard
          quote={anchorLabel(c.anchor)}
          head={c.anchor.kind === 'slide' ? <SlidePartHead a={c.anchor}><Crop c={c} /></SlidePartHead> : undefined}
          start={{ body: c.body, pictures: c.pictures }}
          saveLabel="Save"
          everyone={c.anchor.kind === 'passage' || c.anchor.kind === 'picture' || c.anchor.kind === 'epic' ? undefined : everyone({ view: c.anchor.view, anchor: c.anchor }, () => (void comments.remove(c), close()))}
          onCancel={close}
          onRemove={() => (void comments.remove(c), close())}
          onSave={(w) => {
            const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = c;
            void comments.save(c.id, { ...draft, body: w.body, pictures: w.pictures });
            close();
          }}
        />
      );
    }
  }
  const at = held ? spot(held.rect, width, held.kind === 'bar' ? 40 : 260) : undefined;
  const overlay =
    body && at
      ? createPortal(
          <div className={cn(LAYER.popup, SURFACE, 'dcite rounded-l p-1', held?.kind === 'bar' ? '' : 'w-96 max-w-[calc(100vw-16px)]')} style={at} onKeyDown={(e) => (e.key === 'Escape' ? close() : undefined)}>
            {body}
            {held?.kind === 'mark' ? (
              <div className="flex justify-end">
                <Button size="xs" variant="ghost-muted" onClick={close}>
                  Close
                </Button>
              </div>
            ) : null}
          </div>,
          document.body,
        )
      : null;
  return { host, marks, lit: litHere, overlay };
}
