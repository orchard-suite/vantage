/**
 * Starred in the Spaces panel: the reader's own favorites in their order,
 * dragged or moved with Alt and an arrow, and the organization's pins; then
 * the starred documents, each with its space beside it when the names
 * differ.
 */
import { useEffect, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { FrameWorkspace } from '../../../hub/src/web/frame-model.ts';
import { favoriteList, type Favorite } from '../../../hub/src/favorites/list.ts';
import { Icon } from '../kit/icon.tsx';
import { SpaceTile } from '../kit/marks.tsx';
import { FORM_ICON, StarButton, type PanelCtx } from './spaces.tsx';

/** A list with one entry moved to where another stands. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [x] = next.splice(from, 1);
  if (x !== undefined) next.splice(to, 0, x);
  return next;
}

export function StarredSpaces({ c, bySlug }: { readonly c: PanelCtx; readonly bySlug: ReadonlyMap<string, FrameWorkspace> }) {
  const state = c.frame.user.favorites;
  const list = state ? favoriteList(state, new Set(bySlug.keys())) : [];
  const key = list.map((f) => f.slug).join(' ');
  const [rows, setRows] = useState<readonly Favorite[]>(list);
  const [drag, setDrag] = useState<string | null>(null);
  // The frame is the truth: a save or another tab's change brings a new list.
  useEffect(() => setRows(list), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!state) return null;
  const save = (next: readonly Favorite[]): void => {
    void c.saveFavorites(next.filter((f) => !f.pinned).map((f) => f.slug));
  };
  const over = (e: DragEvent<HTMLDivElement>, slug: string): void => {
    if (!drag || drag === slug) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const from = rows.findIndex((f) => f.slug === drag);
    let to = rows.findIndex((f) => f.slug === slug);
    if (e.clientY > box.top + box.height / 2 && to < from) to += 1;
    else if (e.clientY <= box.top + box.height / 2 && to > from) to -= 1;
    if (from !== to) setRows(moved(rows, from, to));
  };
  const key2 = (e: KeyboardEvent<HTMLDivElement>, i: number): void => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const to = e.key === 'ArrowUp' ? i - 1 : i + 1;
    if (to < 0 || to >= rows.length) return;
    const next = moved(rows, i, to);
    setRows(next);
    save(next);
  };
  const stars = c.frame.shell.starred;
  return (
    <>
      <div className="spx-sec rule">Starred</div>
      {rows.length ? (
        <nav className="spx-list" aria-label="Starred" data-favorites onDrop={(e) => drag && e.preventDefault()}>
          {rows.map((f, i) => {
            const w = bySlug.get(f.slug);
            if (!w) return null;
            return (
              <div
                key={f.slug}
                className={`side-row${drag === f.slug ? ' dragging' : ''}`}
                data-fav={f.slug}
                {...(f.pinned ? { 'data-pinned': '' } : { 'data-own': '', draggable: true })}
                onDragStart={(e) => {
                  if (f.pinned) return;
                  setDrag(f.slug);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', f.slug);
                }}
                onDragOver={(e) => over(e, f.slug)}
                onDragEnd={() => {
                  if (!drag) return;
                  setDrag(null);
                  save(rows);
                }}
                onKeyDown={(e) => key2(e, i)}
              >
                <a className="nv sp-row" href={`/w/${encodeURIComponent(w.slug)}`}>
                  <SpaceTile slug={w.slug} name={w.name} />
                  <span className="t">{w.name}</span>
                </a>
                <StarButton c={c} slug={f.slug} name={w.name} hidden={false} />
              </div>
            );
          })}
        </nav>
      ) : stars.length ? null : (
        <p className="side-hint">Star a space or a document to keep it here.</p>
      )}
      {stars.length ? (
        <nav className="spx-list" aria-label="Starred documents">
          {stars.map((d) => (
            <a key={d.href} className="nv" href={d.href}>
              <Icon name={FORM_ICON[d.form]} size={14} />
              <span className="t">
                {d.name}
                {d.space === d.name ? null : <span className="sub"> {d.space}</span>}
              </span>
            </a>
          ))}
        </nav>
      ) : null}
    </>
  );
}
