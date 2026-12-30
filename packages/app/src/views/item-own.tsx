/**
 * What the asker of a request may change on it (VAN-3155 points 11 and 12):
 * its title and words, who reads it where its type is open, and that it
 * repeats another they can read. Each is the call an agent makes for them.
 */
import { useState, type FormEvent } from 'react';
import type { OwnRequest } from '../../../hub/src/web/public-item.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

type Panel = 'edit' | 'same' | null;

function Edit({ own, close }: { readonly own: OwnRequest; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title') ?? '').trim();
    const body = String(f.get('body') ?? '').trim();
    const said = { ...(title !== own.title ? { title } : {}), ...(body !== own.words.trim() ? { body } : {}) };
    if (!Object.keys(said).length) return close();
    void w.run('PUT', '/api/v1/items', { item: own.key, ...said }).then((ok) => ok && close());
  };
  return (
    <form className="work-note" onSubmit={submit}>
      <label htmlFor="own-title">What you need</label>
      <input className="field" id="own-title" name="title" maxLength={200} required defaultValue={own.title} />
      <label htmlFor="own-body">Why, and anything else they should know</label>
      <textarea className="field" id="own-body" name="body" rows={6} maxLength={20000} defaultValue={own.words} />
      <div className="rp-acts">
        <button type="button" className="btn sm ghost" onClick={close}>
          Cancel
        </button>
        <button className="btn sm primary" disabled={w.busy}>
          Save
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** Says the request repeats another: the link and the move land in one call, and the hub's refusal of either is what it shows. */
function Same({ own, to, close }: { readonly own: OwnRequest; readonly to: string; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const target = String(new FormData(e.currentTarget).get('target') ?? '').trim();
    void w.run('POST', `${own.api}/links`, { rel: 'duplicates', target }, () => undefined).then(async (ok) => {
      if (ok && (await w.run('POST', `${own.api}/move`, { to }))) close();
    });
  };
  return (
    <form className="work-note" onSubmit={submit}>
      <label htmlFor="own-same">The other request, by its key</label>
      <input className="field" id="own-same" name="target" maxLength={60} required placeholder="REQ-12" autoFocus />
      <div className="rp-acts">
        <button type="button" className="btn sm ghost" onClick={close}>
          Cancel
        </button>
        <button className="btn sm primary" disabled={w.busy}>
          Close this one as the same
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

export function OwnRequestActs({ own }: { readonly own: OwnRequest }) {
  const w = useWrite();
  const [panel, setPanel] = useState<Panel>(null);
  const close = (): void => setPanel(null);
  const open = own.open;
  return (
    <section className="rp-own" aria-label="Your request">
      {panel === 'edit' ? <Edit own={own} close={close} /> : null}
      {panel === 'same' && own.duplicate ? <Same own={own} to={own.duplicate} close={close} /> : null}
      {panel ? null : (
        <div className="rp-acts">
          <button type="button" className="btn sm" onClick={() => setPanel('edit')}>
            Change your words
          </button>
          {own.duplicate ? (
            <button type="button" className="btn sm" onClick={() => setPanel('same')}>
              Same as another request
            </button>
          ) : null}
        </div>
      )}
      {open === undefined ? null : (
        <div className="rp-who">
          <button type="button" className="switch" role="switch" aria-checked={!open} aria-label="Keep it private" disabled={w.busy} onClick={() => void w.run('PUT', '/api/v1/items', { item: own.key, private: open })} />
          <span>
            <b>Keep it private</b>
            <span>{open ? 'Everyone who may file here can read it now.' : 'Only you and the people who work on it can read it.'}</span>
          </span>
        </div>
      )}
      <WriteError text={w.error} />
    </section>
  );
}
