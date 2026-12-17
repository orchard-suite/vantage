/**
 * Pin to dashboard (VAN-5058 point 5): an item, a goal, or a program goes
 * onto one of the reader's dashboards, never onto Today. The choices are
 * the dashboards the reader changes, their own first, and a new one named
 * on the spot. The item page offers it as a menu beside Snooze; a program's
 * page as a header action that opens the same choices in a dialog.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { get } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

export interface PinWhat {
  readonly kind: 'item' | 'program' | 'analytics';
  readonly ref: string;
}

interface Mine {
  readonly ref: string;
  readonly workspace: string;
  /** The name of the space it is in. */
  readonly space: string;
  readonly slug: string;
  readonly name: string;
  readonly own: boolean;
  /** What it already shows, as `kind:ref`. */
  readonly pins: readonly string[];
}

/** The dashboards to pin to, and a new one; `done` runs once it is pinned. */
function Choices({ what, done }: { readonly what: PinWhat; readonly done: () => void }) {
  const w = useWrite();
  const { say } = useActs();
  const [mine, setMine] = useState<readonly Mine[] | undefined>();
  useEffect(() => {
    const stop = new AbortController();
    get<{ dashboards: Mine[] }>('/api/v1/dashboards', stop.signal)
      .then((r) => setMine(r.dashboards))
      .catch(() => stop.signal.aborted || setMine([]));
    return () => stop.abort();
  }, []);
  const pinned = (name: string) => (): void => {
    say(`Pinned to ${name}.`);
    done();
  };
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name) void w.run('POST', '/api/v1/dashboards', { name, widgets: [what] }, () => pinned(name)());
  };
  return (
    <div className="pin-ch">
      {mine === undefined ? <p className="pin-wait">Loading your dashboards</p> : null}
      {mine?.map((d) => {
        const on = d.pins.includes(`${what.kind}:${what.ref}`);
        return (
          <button key={d.ref} role="menuitem" type="button" disabled={w.busy || on} onClick={() => void w.run('POST', `/api/v1/dashboards/${encodeURIComponent(d.workspace)}/${encodeURIComponent(d.slug)}/pin`, what, pinned(d.name))}>
            <Icon name={d.own ? 'grid' : 'users'} size={14} />
            {d.own ? d.name : `${d.name}, shared in ${d.space}`}
            {on ? <span className="wgal-on">Pinned</span> : null}
          </button>
        );
      })}
      <form className="pin-new" onSubmit={make}>
        <label>
          {mine?.length ? 'Or a new dashboard' : 'A new dashboard'}
          <input className="field" name="name" maxLength={120} required placeholder="Its name" autoComplete="off" />
        </label>
        <button className="btn" disabled={w.busy}>
          Pin
        </button>
      </form>
      <WriteError text={w.error} />
    </div>
  );
}

/** The menu on an item's page, beside Snooze. */
export function PinMenu({ what }: { readonly what: PinWhat }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="item-more item-hand pin" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="btn sm" aria-label="Pin to dashboard: show it on a dashboard beside Today">
        <Icon name="pin" size={14} />
        <span className="lbl">Pin</span>
      </summary>
      <div className="menu" role="menu">
        {open ? <Choices what={what} done={() => setOpen(false)} /> : null}
      </div>
    </details>
  );
}

/** The same choices in a dialog, for a page that offers Pin as a header action. */
export function PinDialog({ what, close }: { readonly what: PinWhat; readonly close: () => void }) {
  const at = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    at.current?.showModal();
  }, []);
  return (
    <dialog className="pin-dlg" aria-label="Pin to dashboard" ref={at} onClose={close} onClick={(e) => e.target === at.current && close()}>
      <div className="pin-sheet">
        <header>
          <h2>Pin to dashboard</h2>
          <button type="button" className="btn sm ghost" aria-label="Close" onClick={close}>
            <Icon name="close" size={14} />
          </button>
        </header>
        <Choices what={what} done={close} />
      </div>
    </dialog>
  );
}
