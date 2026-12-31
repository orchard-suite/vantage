/**
 * A space's front door (VAN-3029, VAN-3103): the space's types of request
 * as a catalog, then a title, what the asker needs, and the labels the type
 * they picked asks, and only those (VAN-3155). It is filed as a put of the
 * kind through the same verb every door calls, then opened. It may be kept
 * as a draft instead, which waits in Your requests and is private to its
 * writer (VAN-3155 point 14); a draft opened here is filed by its own send,
 * so the list says which request it became.
 *
 * Opened with no space, the words come first: the hub reads where they
 * belong, and what that space asks follows (request-where.tsx).
 */
import { PageHeader } from '../kit/marks.tsx';
import { WriteError } from '../kit/controls.tsx';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AskedField, AskedType } from '../../../hub/src/web/request-model.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { deskHref } from '../../../hub/src/web/desk-model.ts';
import { Icon } from '../kit/icon.tsx';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { everyone, nameOf } from '../lib/people.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { Near, type Written } from './request-near.tsx';
import { Belongs, useWhere, WhereTo } from './request-where.tsx';
import { draftApi } from './your-requests.tsx';

/** One label the type asks: the control its values take, what it is for, and what a draft already says. */
function Asked({ field: f, was = '' }: { readonly field: AskedField; readonly was?: string }) {
  const [value, setValue] = useState(was);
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
        <input {...same} type="number" step="any" defaultValue={was} min={f.min} max={f.max} />
      ) : f.person ? (
        <>
          <input {...same} type="email" defaultValue={was} list={`${id}-people`} placeholder="Their email" autoComplete="off" maxLength={f.length} />
          <datalist id={`${id}-people`}>
            {everyone().map((p) => (
              <option key={p.address} value={p.address} label={p.name} />
            ))}
          </datalist>
        </>
      ) : (
        <input {...same} type={f.type === 'date' ? 'date' : 'text'} defaultValue={was} maxLength={f.length} />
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
function ForSomeone({ on, turn, was }: { readonly on: boolean; readonly turn: () => void; readonly was: string }) {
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
          <input className="field" id="rq-for" name="for" type="email" defaultValue={was} list="rq-for-people" required maxLength={254} placeholder="Their email" autoComplete="off" aria-describedby="rq-for-hint" />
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
  const was = m.draft;
  const [picked, setPicked] = useState(String(was?.labels['type'] ?? ''));
  const [alone, setAlone] = useState(was?.private === true);
  const [forOther, setForOther] = useState(!!was?.for);
  const [about, setAbout] = useState(m.about ?? []);
  const { say } = useActs();
  const list = useFrame().shell.facts.asker ? '/' : deskHref('requests');
  const form = useRef<HTMLFormElement>(null);
  // The draft this form keeps: the one it opened, or a new one, the same however often it is pressed.
  const [draft] = useState(() => was?.id ?? crypto.randomUUID());
  // What they have written, which the matches beside the form follow; a draft starts with its own words.
  const [words, setWords] = useState<Written>({ title: was?.title ?? '', body: was?.body ?? '' });
  const where = useWhere(m.form, words);
  const to = where.form;
  const types = to?.types ?? [];
  const type = types.length === 1 ? types[0] : types.find((t) => t.name === picked);
  const forSomeone = forOther && !!to?.team;
  /** The request as the form says it now. */
  const written = (at: HTMLFormElement, kind: string): Readonly<Record<string, unknown>> => {
    const f = new FormData(at);
    const text = (name: string): string => String(f.get(name) ?? '').trim();
    const asked = (type?.asks ?? []).flatMap((a): [string, string | number][] => {
      const v = text(`rq-${a.name}`);
      return v ? [[a.name, a.type === 'number' || a.type === 'money' ? Number(v) : v]] : [];
    });
    return { kind, title: text('title'), body: text('body'), ...(type ? { labels: { type: type.name, ...Object.fromEntries(asked) } } : {}), ...(about.length ? { about: about.map((a) => a.target) } : {}), ...(type?.open && alone ? { private: true } : {}), ...(forSomeone && text('for') ? { for: text('for') } : {}) };
  };
  const filed = (a: { readonly key?: string }): void => {
    if (a.key) navigate(`/w/${encodeURIComponent(to?.workspace ?? '')}/work/${encodeURIComponent(a.key)}`);
    else w.fail('Could not send. Try again.');
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!to) return w.fail('The hub is still reading what that space asks. Try again.');
    const said = written(e.currentTarget, to.asks.address);
    if (!was) return void w.run<{ key?: string }>('PUT', '/api/v1/items', said, filed);
    void w.run('PUT', draftApi(was.id), said, () => undefined).then((kept) => (kept ? w.run<{ key?: string }>('POST', `${draftApi(was.id)}/send`, {}, filed) : undefined));
  };
  // A draft needs only its title; the rest may wait.
  const keep = (): void => {
    const at = form.current;
    if (!at?.querySelector<HTMLInputElement>('#rq-title')?.reportValidity() || at.querySelector<HTMLSelectElement>('#rq-where')?.reportValidity() === false) return;
    if (!to) return w.fail('The hub is still reading what that space asks. Try again.');
    void w.run('PUT', draftApi(draft), written(at, to.asks.address), () => {
      say('Kept as a draft. Only you can read it.');
      navigate(list);
    });
  };
  const catalog: ReactNode =
    types.length > 1 ? (
      <fieldset className="rq-types">
        <legend>What are you asking for?</legend>
        <div className="fl-picks">
          {types.map((t) => (
            <label key={t.name} className="fl-pick">
              <input
                type="radio"
                className="radio"
                name="type"
                value={t.name}
                required
                checked={picked === t.name}
                onChange={() => {
                  setPicked(t.name);
                  where.hold();
                }}
              />
              <span>
                <b>{t.title}</b>
                {t.hint ? <span>{t.hint}</span> : null}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    ) : null;
  const someone: ReactNode = to?.team ? <ForSomeone on={forOther} turn={() => setForOther(!forOther)} was={was?.for ?? ''} /> : null;
  const elsewhere = m.form && where.route.pick && where.route.pick.space !== where.to ? where.route.pick : undefined;
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'send' }} title={m.form && to ? `Ask ${to.person ?? to.asks.name}` : 'New request'} sub={m.form ? (to?.scope ? [`It goes to ${to.scope}.`] : []) : ['Say what you need. The hub finds the team it belongs to.']} />
      <form className="work-note" ref={form} onSubmit={submit}>
        {about.map((a) => (
          <p key={a.target} className="rq-about">
            <span>
              It is about {a.href ? <a href={a.href}>{a.title}</a> : <b>{a.title}</b>}
            </span>
            <button type="button" className="ib" aria-label={`It is not about ${a.title}`} onClick={() => setAbout(about.filter((x) => x !== a))}>
              <Icon name="close" size={14} />
            </button>
          </p>
        ))}
        {m.form ? catalog : null}
        {m.form ? someone : null}
        <div className="rq-words">
          <label htmlFor="rq-title">{forSomeone ? 'What they need' : 'What you need'}</label>
          <input className="field" id="rq-title" name="title" maxLength={200} required defaultValue={was?.title} placeholder="A short sentence" onChange={(e) => setWords({ ...words, title: e.target.value })} />
          <label htmlFor="rq-body">Why, and anything else they should know</label>
          <textarea className="field" id="rq-body" name="body" rows={6} maxLength={20000} defaultValue={was?.body} onChange={(e) => setWords({ ...words, body: e.target.value })} />
          {elsewhere ? <Belongs pick={elsewhere} at={where} /> : null}
          {where.to ? <Near space={where.to} written={words} /> : null}
        </div>
        {m.form ? null : <WhereTo at={where} places={m.places ?? []} />}
        {m.form ? null : catalog}
        {m.form ? null : someone}
        {type?.asks.map((a) => <Asked key={`${where.to}-${a.name}`} field={a} was={String(was?.labels[a.name] ?? '')} />)}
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
        <div className="rq-acts">
          <button className="btn primary sm" disabled={w.busy}>
            <Icon name="plus" size={15} />
            File the request
          </button>
          <button type="button" className="btn sm" disabled={w.busy} onClick={keep}>
            {was ? 'Save the draft' : 'Keep as a draft'}
          </button>
        </div>
        {to?.mail ? (
          <p className="f-hint">
            Or send a mail to <a href={`mailto:${to.mail}`}>{to.mail}</a>, from the address you sign in with. The subject becomes the title.
          </p>
        ) : null}
        <WriteError text={w.error} />
      </form>
    </>
  );
}
