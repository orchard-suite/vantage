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
import { KeyChip, PageTitle } from '../kit/marks.tsx';
import { EpicMark } from './item-epic.tsx';
import { TypeChip } from './list/rows.tsx';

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

/**
 * The top of an item's page (VAN-5084): one line that says what it is (its
 * type, how much it matters, its size) with the page's quiet acts at its
 * end, the title as wide as the page, and one line for what it is part of.
 */
export function ItemTitle({ m, title: t, acts, under }: { readonly m: ItemModel; readonly title: Title; readonly acts?: ReactNode; readonly under?: ReactNode }) {
  const epic = !!m.epic && !!m.parts;
  return (
    <header className="it-top">
      <div className="it-mark">
        {epic ? <EpicMark n={m.route?.nodes.find((n) => n.key === m.key)?.parts.length ?? m.parts!.total} /> : m.mark ? <TypeChip t={m.mark.type} /> : null}
        {m.mark?.facts.map((f) => (
          <span key={f}>{f}</span>
        ))}
        <span className="it-key">
          <KeyChip k={m.key} {...(m.href ? { href: m.href } : {})} />
        </span>
        <span className="it-acts">
          {acts}
          {t.may && !t.editing ? (
            <>
              <button type="button" className="it-act wide" disabled={t.locked} onClick={() => t.edit(true)}>
                <Icon name="pencil" size={14} />
                Rename
              </button>
              {t.closed ? (
                <button type="button" className="it-act wide" disabled={t.busy} onClick={t.remove}>
                  Remove
                </button>
              ) : null}
            </>
          ) : null}
        </span>
      </div>
      {t.editing ? (
        <form onSubmit={t.rename}>
          <input className="field" name="title" defaultValue={m.title} aria-label="Title" maxLength={300} autoFocus onKeyDown={(e) => e.key === 'Escape' && t.edit(false)} />
          <button className="btn sm primary" disabled={t.busy}>
            Save
          </button>
          <button type="button" className="btn sm ghost" onClick={() => t.edit(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <PageTitle>{m.title}</PageTitle>
      )}
      {under}
      <WriteError text={t.error} />
    </header>
  );
}
