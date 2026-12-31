/**
 * A space's front door (VAN-3029, VAN-3103): the space's types of request
 * as a catalog, then a title, what the asker needs, and the labels the type
 * they picked asks, and only those (VAN-3155). It is filed as a put of the
 * kind through the same verb every door calls, then opened.
 */
import { PageHeader } from '../kit/marks.tsx';
import { WriteError } from '../kit/controls.tsx';
import { useState, type FormEvent } from 'react';
import type { AskedField, AskedType } from '../../../hub/src/web/request-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Icon } from '../kit/icon.tsx';
import { everyone, nameOf } from '../lib/people.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { Near, type Written } from './request-near.tsx';

/** One label the type asks: the control its values take, and what it is for. */
function Asked({ field: f }: { readonly field: AskedField }) {
  const [value, setValue] = useState('');
  const id = `rq-${f.name}`;
  const hint = f.choices?.find((c) => c.value === value)?.hint ?? f.hint;
  const same = { id, name: id, className: 'field', required: !!f.required, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) };
  return (
    <>
      <label htmlFor={id}>{f.required ? f.title : `${f.title} (if you know)`}</label>
      {f.choices ? (
        <select {...same} value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Pick one</option>
          {f.choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value}
            </option>
          ))}
        </select>
      ) : f.type === 'number' || f.type === 'money' ? (
        <input {...same} type="number" step="any" min={f.min} max={f.max} />
      ) : f.person ? (
        <>
          <input {...same} type="email" list={`${id}-people`} placeholder="Their email" autoComplete="off" maxLength={f.length} />
          <datalist id={`${id}-people`}>
            {everyone().map((p) => (
              <option key={p.address} value={p.address} label={p.name} />
            ))}
          </datalist>
        </>
      ) : (
        <input {...same} type={f.type === 'date' ? 'date' : 'text'} maxLength={f.length} />
      )}
      {hint ? (
        <span className="f-hint" id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
    </>
  );
}

/** Who has to say yes before the team takes it on, said before it is filed; nothing for a type nobody approves. */
function Approvers({ type }: { readonly type: AskedType }) {
  const named = [...(type.approvers ?? []).map((a) => nameOf(a)), ...(type.asks.some((a) => a.person) ? ['the person you name'] : [])];
  if (!named.length) return null;
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
  return <span className="f-hint">{`Before the team can take it on, ${list} ${named.length === 1 ? 'has' : 'each have'} to approve it. The hub asks for you.`}</span>;
}

/** A member of the team files for the person who asked them: that person is its asker, and the request says who filed it. */
function ForSomeone({ on, turn }: { readonly on: boolean; readonly turn: () => void }) {
  return (
    <>
      <div className="rp-who">
        <button type="button" className="switch" role="switch" aria-checked={on} aria-label="File it for someone else" onClick={turn} />
        <span>
          <b>File it for someone else</b>
          <span>{on ? 'They are who asked, and they hear each step. The request says you filed it.' : 'For a person who asked you in a call, a mail, or a chat.'}</span>
        </span>
      </div>
      {on ? (
        <>
          <label htmlFor="rq-for">Who asked</label>
          <input className="field" id="rq-for" name="for" type="email" list="rq-for-people" required maxLength={254} placeholder="Their email" autoComplete="off" aria-describedby="rq-for-hint" />
          <datalist id="rq-for-people">
            {everyone().map((p) => (
              <option key={p.address} value={p.address} label={p.name} />
            ))}
          </datalist>
          <span className="f-hint" id="rq-for-hint">
            Someone who never signed in is told by mail.
          </span>
        </>
      ) : null}
    </>
  );
}

export function RequestView({ view: m }: { readonly view: ViewOf<'request'> }) {
  const w = useWrite();
  // One type is no choice; among more, the asker picks and nothing is picked for them.
  const [picked, setPicked] = useState(m.types.length === 1 ? m.types[0]!.name : '');
  const [alone, setAlone] = useState(false);
  const [forOther, setForOther] = useState(false);
  const [written, setWritten] = useState<Written>({ title: '', body: '' });
  const type = m.types.find((t) => t.name === picked);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (name: string): string => String(f.get(name) ?? '').trim();
    const asked = (type?.asks ?? []).flatMap((a): [string, string | number][] => {
      const v = text(`rq-${a.name}`);
      return v ? [[a.name, a.type === 'number' || a.type === 'money' ? Number(v) : v]] : [];
    });
    void w.run<{ key?: string }>('PUT', '/api/v1/items', { kind: m.asks.address, title: text('title'), body: text('body'), ...(type ? { labels: { type: type.name, ...Object.fromEntries(asked) } } : {}), ...(type?.open && alone ? { private: true } : {}), ...(forOther ? { for: text('for') } : {}) }, (a) => {
      if (a.key) navigate(`/w/${encodeURIComponent(m.workspace)}/work/${encodeURIComponent(a.key)}`);
      else w.fail('Could not send. Try again.');
    });
  };
  return (
    <>
      <PageHeader
        tile={{ form: 'icon', icon: 'send' }}
        title={`Ask ${m.asks.name}`}
        sub={m.scope ? [`It goes to ${m.scope}.`] : []}
      />
      <form className="work-note" onSubmit={submit}>
        {m.types.length > 1 ? (
          <fieldset className="rq-types">
            <legend>What are you asking for?</legend>
            <div className="fl-picks">
              {m.types.map((t) => (
                <label key={t.name} className="fl-pick">
                  <input type="radio" className="radio" name="type" value={t.name} required checked={picked === t.name} onChange={() => setPicked(t.name)} />
                  <span>
                    <b>{t.title}</b>
                    {t.hint ? <span>{t.hint}</span> : null}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {m.team ? <ForSomeone on={forOther} turn={() => setForOther(!forOther)} /> : null}
        <div className="rq-words">
          <label htmlFor="rq-title">{forOther ? 'What they need' : 'What you need'}</label>
          <input className="field" id="rq-title" name="title" maxLength={200} required placeholder="A short sentence" onChange={(e) => setWritten({ ...written, title: e.target.value })} />
          <label htmlFor="rq-body">Why, and anything else they should know</label>
          <textarea className="field" id="rq-body" name="body" rows={6} maxLength={20000} onChange={(e) => setWritten({ ...written, body: e.target.value })} />
          <Near space={m.workspace} written={written} />
        </div>
        {type?.asks.map((a) => <Asked key={a.name} field={a} />)}
        {type ? <Approvers type={type} /> : null}
        {type ? (
          type.open ? (
            <div className="rp-who">
              <button type="button" className="switch" role="switch" aria-checked={alone} aria-label="Keep it private" onClick={() => setAlone(!alone)} />
              <span>
                <b>Keep it private</b>
                <span>{alone ? 'Only you and the people who work on it can read it.' : 'Everyone who may file here can read what you ask and the replies.'}</span>
              </span>
            </div>
          ) : (
            <span className="f-hint">Only you and the people who work on it can read it.</span>
          )
        ) : null}
        <button className="btn primary sm" disabled={w.busy}>
          <Icon name="plus" size={15} />
          File the request
        </button>
        <WriteError text={w.error} />
      </form>
    </>
  );
}
