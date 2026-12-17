/**
 * An item's title, and for a reader who may change it, Rename and Remove
 * in place: the page and the peek that draws it. Rename sends the same
 * item put an agent sends; Remove sends discard (VAN-3109), which the hub
 * takes only for a closed item, so an open one is parked by its moves
 * first.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';

/** Where a removed item's reader goes: its space's work. */
const workOf = (href: string | undefined): string | undefined => (href?.includes('/work/') ? `${href.split('/work/')[0]}?tab=work` : undefined);

/** The item's page header: its ring, its title, the lines given over and under it, and Rename and Remove for a reader who may. */
export function ItemTitle({ m, above, sub }: { readonly m: ItemModel; readonly above?: ReactNode; readonly sub?: readonly ReactNode[] }) {
  const w = useWrite();
  const [editing, setEditing] = useState(false);
  const may = m.days.edit;
  const closed = m.cls === 'done' || m.cls === 'parked';
  const rename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title') ?? '').trim();
    if (!title || title === m.title) return setEditing(false);
    void w.run('PUT', '/api/v1/items', { item: m.key, title }).then((ok) => ok && setEditing(false));
  };
  const remove = (): void => {
    if (!window.confirm(`Remove ${m.key}? It leaves every list, and its owner or a space owner can bring it back.`)) return;
    void w.run('POST', `/api/v1/items/${encodeURIComponent(m.key)}/discard`, { note: 'Removed from its page' }, () => {
      const to = workOf(m.href);
      if (to) window.location.assign(to);
    });
  };
  const editor = editing ? (
    <form onSubmit={rename}>
      <input className="field" name="title" defaultValue={m.title} aria-label="Title" maxLength={300} autoFocus onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
      <button className="btn sm primary" disabled={w.busy}>
        Save
      </button>
      <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>
        Cancel
      </button>
    </form>
  ) : undefined;
  const actions =
    may && !editing ? (
      <>
        <button type="button" className="btn sm ghost" onClick={() => setEditing(true)}>
          <Icon name="pencil" size={14} />
          Rename
        </button>
        {closed ? (
          <button type="button" className="btn sm ghost" disabled={w.busy} onClick={remove}>
            Remove
          </button>
        ) : null}
      </>
    ) : undefined;
  return (
    <>
      <PageHeader tile={{ form: 'item', ring: m.cls }} title={m.title} {...(above ? { above } : {})} {...(sub ? { sub } : {})} {...(editor ? { editor } : {})} {...(actions ? { actions } : {})} />
      <WriteError text={w.error} />
    </>
  );
}
