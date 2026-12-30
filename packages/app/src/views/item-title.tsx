/**
 * An item's title, and for a reader who may change it, Rename and Remove
 * in place: the page and the peek that draws it. Rename sends the same
 * item put an agent sends; Remove sends discard (VAN-3109), which the hub
 * takes only for a closed item, so an open one is parked by its moves
 * first. On a phone the two sit in the card's menu, so the top of the page
 * is the work (VAN-5067).
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';

/** Where a removed item's reader goes: its space's work. */
const workOf = (href: string | undefined): string | undefined => (href?.includes('/work/') ? `${href.split('/work/')[0]}?tab=work` : undefined);

/** The title's acts and their state, held where both the header and the card's menu reach them. */
export interface Title {
  /** The reader may change it. */
  readonly may: boolean;
  /** An agent of the hub's works on it, so nothing changes it until that ends. */
  readonly locked: boolean;
  /** It ended, so it can be removed. */
  readonly closed: boolean;
  readonly editing: boolean;
  readonly edit: (on: boolean) => void;
  readonly rename: (e: FormEvent<HTMLFormElement>) => void;
  readonly remove: () => void;
  readonly busy: boolean;
  readonly error: string | null;
}

export function useTitle(m: ItemModel): Title {
  const [editing, edit] = useState(false);
  const w = useWrite({ held: editing });
  const rename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title') ?? '').trim();
    if (!title || title === m.title) return edit(false);
    void w.run('PUT', '/api/v1/items', { item: m.key, title }).then((ok) => ok && edit(false));
  };
  const remove = (): void => {
    if (!window.confirm(`Remove ${m.key}? It leaves every list, and its owner or a space owner can bring it back.`)) return;
    void w.run('POST', `/api/v1/items/${encodeURIComponent(m.key)}/discard`, { note: 'Removed from its page' }, () => {
      const to = workOf(m.href);
      if (to) window.location.assign(to);
    });
  };
  return { may: m.days.edit || !!m.locked?.edits, locked: !!m.locked, closed: m.cls === 'done' || m.cls === 'parked', editing, edit, rename, remove, busy: w.busy, error: w.error };
}

/** The item's page header: its ring, its title, the lines given over and under it, and Rename and Remove for a reader who may. A page whose card also offers them hands in the one state both share. */
export function ItemTitle({ m, above, sub, title }: { readonly m: ItemModel; readonly above?: ReactNode; readonly sub?: readonly ReactNode[]; readonly title?: Title }) {
  const own = useTitle(m);
  const t = title ?? own;
  const editor = t.editing ? (
    <form onSubmit={t.rename}>
      <input className="field" name="title" defaultValue={m.title} aria-label="Title" maxLength={300} autoFocus onKeyDown={(e) => e.key === 'Escape' && t.edit(false)} />
      <button className="btn sm primary" disabled={t.busy}>
        Save
      </button>
      <button type="button" className="btn sm ghost" onClick={() => t.edit(false)}>
        Cancel
      </button>
    </form>
  ) : undefined;
  const actions =
    t.may && !t.editing ? (
      <>
        <button type="button" className="btn sm ghost" disabled={t.locked} onClick={() => t.edit(true)}>
          <Icon name="pencil" size={14} />
          Rename
        </button>
        {t.closed ? (
          <button type="button" className="btn sm ghost" disabled={t.busy} onClick={t.remove}>
            Remove
          </button>
        ) : null}
      </>
    ) : undefined;
  return (
    <>
      <PageHeader tile={{ form: 'item', ring: m.cls }} title={m.title} {...(above ? { above } : {})} {...(sub ? { sub } : {})} {...(editor ? { editor } : {})} {...(actions ? { actions } : {})} />
      <WriteError text={t.error} />
    </>
  );
}
