/**
 * How one person works a desk's queue (VAN-3094), for them and for whoever
 * runs the desk: each number beside the middle of everyone who works it,
 * the cases behind it, and what to have in mind before a talk about it.
 */
import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ask, type PersonNumbers } from '../../../hub/src/service-desk/numbers/shape.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { WriteError } from '../kit/controls.tsx';
import { PageHeader, PersonFace } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { get } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { CasesDialog, type Ask } from './desk-cases.tsx';

type Person = ViewOf<'desk-person'>;

function Note({ m, onDone }: { readonly m: Person; readonly onDone: () => void }) {
  const w = useWrite({ held: true });
  const { say } = useActs();
  const id = useId();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get('text'));
    void w.run('PUT', '/api/v1/service-desk/note', { desk: m.space.slug, who: m.person.id, text }).then((ok) => {
      if (!ok) return;
      say(text.trim() ? 'The note is kept.' : 'The note is gone.');
      onDone();
    });
  };
  return (
    <form className="dn-card dn-note" onSubmit={submit}>
      <label htmlFor={id}>{m.talk ? `For the talk ${/^\d|^[A-Z]/.test(m.talk) ? 'on ' : ''}${m.talk}` : 'For your next talk'}</label>
      <textarea id={id} name="text" className="field" rows={4} maxLength={4000} defaultValue={m.note} autoFocus />
      <div className="dn-acts">
        <button className="btn primary" disabled={w.busy}>
          Keep it
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Close
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

function Rows({ m, n, open }: { readonly m: Person; readonly n: PersonNumbers; readonly open: (what: Ask['what']) => void }) {
  const first = m.person.me ? 'You' : m.person.name.split(' ')[0]!;
  return (
    <section className="dn-card dn-wide" aria-label={`How ${m.person.me ? 'you work' : `${first} works`} the queue`}>
      <table className="dn-table dn-person">
        <thead>
          <tr>
            <th scope="col">How {m.person.me ? 'you work' : `${first} works`} the queue</th>
            <th scope="col" className="n">
              {first}
            </th>
            {n.middle ? (
              <th scope="col" className="n">
                Desk middle
              </th>
            ) : null}
            <th scope="col" className="n">
              See them
            </th>
          </tr>
        </thead>
        <tbody>
          {n.rows.map((r) => (
            <tr key={r.what}>
              <th scope="row">
                {r.label}
                {r.line ? <small>{r.line}</small> : null}
              </th>
              <td className="n">
                <span className={`dn-pill ${r.tone}`}>{r.mine}</span>
              </td>
              {n.middle ? (
                <td className="n" data-of="Desk middle">
                  {r.desk}
                </td>
              ) : null}
              <td className="n">
                {r.see ? (
                  <button type="button" className="dn-see" aria-haspopup="dialog" aria-label={`${r.label}: see ${r.see}`} onClick={() => open(r.what)}>
                    {r.see}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const Side = ({ title, says }: { readonly title: string; readonly says: readonly string[] }) =>
  says.length ? (
    <section className="dn-card">
      <h2>{title}</h2>
      {says.map((s) => (
        <p key={s} className="dn-says">
          {s}
        </p>
      ))}
    </section>
  ) : null;

export function DeskPersonView({ view: m }: { readonly view: Person }) {
  const [asked, setAsked] = useState<Ask>();
  const [writes, setWrites] = useState(false);
  const url = `/api/v1/service-desk/numbers/${encodeURIComponent(m.space.slug)}/person/${encodeURIComponent(m.person.id)}${ask(m.before ? { before: String(m.before) } : {})}`;
  const r = useQuery({ queryKey: ['desk-person', url], queryFn: ({ signal }) => get<PersonNumbers>(url, signal), retry: false });
  const n = r.data;
  return (
    <div className="dnum">
      <PageHeader
        lead={<PersonFace who={{ id: m.person.id, name: m.person.who }} size="lg" />}
        title={m.person.name}
        mode={<span className="qd-of">{m.before ? m.when : 'last 30 days'}</span>}
        actions={
          <>
            {m.later ? (
              <a className="btn" href={m.later}>
                After that
              </a>
            ) : null}
            {m.earlier ? (
              <a className="btn" href={m.earlier}>
                Before that
              </a>
            ) : null}
            {writes ? null : (
              <button type="button" className="btn primary" onClick={() => setWrites(true)}>
                {m.note ? 'Open the note for our talk' : 'Write a note for our talk'}
              </button>
            )}
          </>
        }
      />
      {writes ? <Note m={m} onDone={() => setWrites(false)} /> : null}
      {n ? (
        <div className="dn-man">
          <Rows m={m} n={n} open={(what) => setAsked({ what, slug: m.space.slug, who: m.person.id, before: m.before })} />
          <div className="dn-side">
            <Side title="Before you judge it" says={n.judge} />
            <Side title="Worth asking" says={n.ask} />
            <Side title="Going well" says={n.well ? [n.well] : []} />
          </div>
        </div>
      ) : (
        <p className="dn-sub">{r.isError ? 'These numbers could not be read. Load the page again in a minute.' : 'Reading the last tickets and calls.'}</p>
      )}
      {asked ? <CasesDialog of={asked} onClose={() => setAsked(undefined)} /> : null}
    </div>
  );
}
