/**
 * A document in a list (VAN-5017, VAN-5044): its row, its state pill, its
 * star, and its menu (an open copy out of a restricted area, a move to a
 * folder, the archive, and a delete that asks once more). Every change goes through the
 * API and then reads the page again.
 */
import { useRef, useState } from 'react';
import { clockOf, updatedLabel } from '../../../hub/src/day.ts';
import { docUrl, type LibraryDoc, type LibraryFolder } from '../../../hub/src/web/library-model.ts';
import { Icon } from '../kit/icon.tsx';
import { useDismiss } from '../kit/controls.tsx';
import { FORM_ICON } from '../frame/spaces.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { nameOf } from '../lib/people.ts';

/** "3h ago" on a card; the exact time rides in the title. */
export function When({ at }: { readonly at: string }) {
  const d = new Date(at);
  return <span title={clockOf(d)}>{updatedLabel(d).replace(/^Updated /, '').replace(/^just now$/, 'Just now')}</span>;
}

/** What a card says about its state: still drawing, out of step with its sources, or live from them. */
export function StatusPill({ d }: { readonly d: Pick<LibraryDoc, 'rendered' | 'drift' | 'sources'> }) {
  if (!d.rendered) return <span className="pill info busy">Rendering</span>;
  if (d.drift)
    return (
      <span className="pill warn" title="Boxes that no longer match what the sources found">
        {d.drift} drifted
      </span>
    );
  if (d.sources.length)
    return (
      <span className="pill ok" title={d.sources.join(', ')}>
        Live from {d.sources[0]}
        {d.sources.length > 1 ? ` +${d.sources.length - 1}` : ''}
      </span>
    );
  return null;
}

/** The star: it flips at once, and back if the hub refuses. */
export function StarButton({ d }: { readonly d: Pick<LibraryDoc, 'id' | 'name' | 'starred'> }) {
  const { say, refresh } = useActs();
  const [on, setOn] = useState(d.starred);
  const flip = (): void => {
    const next = !on;
    setOn(next);
    send(next ? 'PUT' : 'DELETE', `/api/v1/documents/${encodeURIComponent(d.id)}/star`)
      .then(refresh)
      .catch((e: Error) => {
        setOn(!next);
        say(e.message);
      });
  };
  return (
    <button className="star-btn" type="button" aria-pressed={on} aria-label={`${on ? 'Remove the star from' : 'Star'} ${d.name}`} title={on ? 'Starred' : 'Star'} onClick={flip}>
      <Icon name="star" size={15} />
    </button>
  );
}

/** The card's menu: an open copy (the reader's own restricted area), move to a folder (an author), and delete (as the space's rule lets). */
export function MoreMenu({ d, folders, restricted }: { readonly d: LibraryDoc; readonly folders: readonly LibraryFolder[] | undefined; readonly restricted: boolean }) {
  const { say, refresh } = useActs();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const at = useRef<HTMLDetailsElement>(null);
  const close = (): void => {
    setOpen(false);
    setAsking(false);
  };
  useDismiss(open, close, at);
  if (!folders && !d.deletable && !restricted) return null;
  const doing = (p: Promise<unknown>): void => {
    setBusy(true);
    p.then(() => {
      close();
      return refresh();
    })
      .catch((e: Error) => say(e.message))
      .finally(() => setBusy(false));
  };
  const id = encodeURIComponent(d.id);
  const move = (folderId: string | null): void => doing(send('PUT', `/api/v1/documents/${id}/folder`, { folderId }));
  const copy = (): void => {
    setBusy(true);
    send<{ url: string }>('POST', `/api/v1/documents/${id}/open-copy`)
      .then((j) => location.assign(j.url))
      .catch((e: Error) => {
        setBusy(false);
        say(e.message);
      });
  };
  return (
    <details className="card-more" ref={at} open={open}>
      <summary
        className="btn ghost sm icon"
        aria-label={`More for ${d.name}`}
        title="More"
        onClick={(e) => {
          e.preventDefault();
          if (open) close();
          else setOpen(true);
        }}
      >
        <Icon name="more" size={15} />
      </summary>
      {open ? (
        <div className="menu" role="menu">
          {restricted ? (
            <>
              <button type="button" role="menuitem" disabled={busy} title="A copy in your space, without the restricted blocks" onClick={copy}>
                <Icon name="copy" size={14} />
                <span>Make an open copy</span>
              </button>
              {folders || d.deletable ? <div role="separator" /> : null}
            </>
          ) : null}
          {folders ? (
            <>
              <div className="group caps">Move to</div>
              {folders.length ? null : <p className="group f-hint">No folders yet. Make one above the list.</p>}
              {folders.map((f) => (
                <button key={f.id} type="button" role="menuitem" disabled={busy} {...(f.id === d.folderId ? { 'aria-current': true } : {})} onClick={() => move(f.id)}>
                  <Icon name="layers" size={14} />
                  <span>{f.name}</span>
                  {f.id === d.folderId ? (
                    <span className="k">
                      <Icon name="check" size={13} />
                    </span>
                  ) : null}
                </button>
              ))}
              {d.folderId ? (
                <>
                  <div role="separator" />
                  <button type="button" role="menuitem" disabled={busy} onClick={() => move(null)}>
                    Take out of the folder
                  </button>
                </>
              ) : null}
              <div role="separator" />
              <button type="button" role="menuitem" disabled={busy} title={d.aside === 'archived' ? undefined : 'Out of the list; it still opens by its address'} onClick={() => doing(send('PATCH', '/api/v1/pages/fields', { document: `${d.space}/${d.slug}`, archived: d.aside !== 'archived' }))}>
                <Icon name="inbox" size={14} />
                <span>{d.aside === 'archived' ? 'Put it back in use' : 'Archive'}</span>
              </button>
            </>
          ) : null}
          {d.deletable ? (
            <>
              {folders ? <div role="separator" /> : null}
              {asking ? (
                <div className="del-ask">
                  <p>
                    Delete <b>{d.name}</b> with its history, comments, and links? You cannot undo this.
                  </p>
                  <div className="del-acts">
                    <button className="btn ghost sm" type="button" onClick={() => setAsking(false)}>
                      Keep it
                    </button>
                    <button className="btn danger sm" type="button" disabled={busy} autoFocus onClick={() => doing(send('DELETE', `/api/v1/documents/${id}`))}>
                      Delete
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" role="menuitem" className="bad" onClick={() => setAsking(true)}>
                  <Icon name="trash" size={14} />
                  <span>Delete diagram</span>
                </button>
              )}
            </>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}

const firstName = (who: string): string => nameOf(who).split(/\s+/)[0]!;

/** A document as a row of the Library's list: its form, its name, where it is, what it holds, who changed it last, and when. */
export function DocRow({ d, spaceName, folders, restricted }: { readonly d: LibraryDoc; readonly spaceName: string; readonly folders: readonly LibraryFolder[] | undefined; readonly restricted: boolean }) {
  return (
    <li className="lr">
      <a className="lr-main" href={docUrl(d.space, d.slug)}>
        <span className="lr-ico">
          <Icon name={FORM_ICON[d.form]} size={15} />
        </span>
        <span className="lr-b">
          <span className="lr-name">{d.name}</span>
          <span className="lr-m">
            <span>{spaceName}</span>
            {d.held ? <span>{d.held}</span> : null}
            {d.who ? <span>by {firstName(d.who)}</span> : null}
          </span>
        </span>
        <StatusPill d={d} />
        <span className="lr-when">
          <When at={d.updatedAt} />
        </span>
      </a>
      <MoreMenu d={d} folders={folders} restricted={restricted} />
      <StarButton d={d} />
    </li>
  );
}

/** A document as a tile, for the Library's Tiles look: its picture, its name, where it is, who changed it last, and when. */
export function DocTile({ d, spaceName, folders, restricted }: { readonly d: LibraryDoc; readonly spaceName: string; readonly folders: readonly LibraryFolder[] | undefined; readonly restricted: boolean }) {
  const url = docUrl(d.space, d.slug);
  return (
    <li className="ltile">
      <a className="cover" href={url} aria-label={`Open ${d.name}`} />
      <div className={`ltile-thumb${d.thumb ? '' : ' none'}`}>
        {d.thumb ? (
          <img src={`${url}/thumb.svg`} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className="ltile-mark">
            <Icon name={FORM_ICON[d.form]} size={28} />
          </span>
        )}
        <StatusPill d={d} />
      </div>
      <div className="ltile-body">
        <span className="ltile-name">
          <Icon name={FORM_ICON[d.form]} size={14} />
          <span title={d.name}>{d.name}</span>
        </span>
        <span className="ltile-foot">
          <span>{spaceName}</span>
          {d.who ? <span className="nm">{firstName(d.who)}</span> : null}
          <When at={d.updatedAt} />
        </span>
      </div>
      <div className="ltile-acts">
        <MoreMenu d={d} folders={folders} restricted={restricted} />
        <StarButton d={d} />
      </div>
    </li>
  );
}
