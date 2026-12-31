/**
 * The types of request an action fulfils, on their kind's flow page
 * (VAN-3163 point 6): each with the Orrery action bound to it, which the
 * type's owner or a lead of the space picks here. The pick is written into
 * the action in Orrery, and read from there.
 */
import type { RequestTypes, TypeRow } from '../../../hub/src/flow/type-actions-shape.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';

function Type({ t, m }: { readonly t: TypeRow; readonly m: RequestTypes }) {
  const w = useWrite();
  const one = t.bound.length === 1 ? t.bound[0] : undefined;
  // An action bound by someone else may be one the reader cannot run, and still shows as the pick.
  const offered = [...t.bound.filter((b) => !m.offered.some((o) => o.id === b.id)), ...m.offered];
  const set = (id: string): void => void w.run('PUT', `/api/v1/kinds/${encodeURIComponent(m.address.replace('/', ':'))}/types/${encodeURIComponent(t.name)}/action`, { action: id || null });
  return (
    <div className="st-row fl-type">
      <div className="st-lab">
        <b>{t.title}</b>
        {t.hint ? <small>{t.hint}</small> : null}
        {t.owner ? <small>Owned by {t.owner}</small> : null}
      </div>
      <div className="fl-type-at">
        {t.edits && !m.error ? (
          <label className="fl-field">
            <span className="caps">Action</span>
            <select className="field" value={one?.id ?? ''} disabled={w.busy} onChange={(e) => set(e.target.value)}>
              <option value="">{t.bound.length > 1 ? 'Pick the one to keep' : 'No action'}</option>
              {offered.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {t.bound.map((a) => (
          <span key={a.id}>
            {a.href ? (
              <a className="link" href={a.href}>
                {t.edits && one ? 'Open it in Orrery' : a.title}
              </a>
            ) : t.edits && one ? null : (
              a.title
            )}
          </span>
        ))}
        {m.error ? null : t.bound.length === 0 ? <span className="pill warn">None set, so none can be accepted</span> : t.bound.length > 1 ? <span className="pill bad">Several set, so none can be accepted</span> : null}
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

export function TypeActions({ m }: { readonly m: RequestTypes }) {
  return (
    <section className="st-sec fl-types" id="fl-types" aria-labelledby="fl-types-h">
      <div className="st-h">
        <h2 id="fl-types-h">Requests an action fulfils</h2>
        <p>Accepting one starts its action in Orrery, in the name of the person who accepts. The request is resolved when the action finishes.</p>
      </div>
      {m.types.map((t) => (
        <Type key={`${t.name}:${t.bound.map((a) => a.id).join()}`} t={t} m={m} />
      ))}
      {m.error ? <p className="none">Orrery: {m.error}</p> : null}
    </section>
  );
}
