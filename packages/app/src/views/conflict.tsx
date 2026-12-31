/**
 * One conflict between records, as a ruling to read (VAN-3072): a headline
 * that says the suggested fix, the records with the change shown in place,
 * then why they clash, what the fix keeps, the evidence, and the case
 * against. The ruling sits docked at the foot: a person who rules every
 * record settles it in one act, a decline or a "not a conflict" with a
 * note; everyone else reads who it waits on.
 */
import { useState, type FormEvent } from 'react';
import type { ConflictDock } from '../../../hub/src/web/conflict-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { SURE_STEPS, SURE_WORDS } from '../../../hub/src/conflicts/sure.ts';
import { Alert } from '../kit/alert.tsx';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PersonLine, PageHeader } from '../kit/marks.tsx';
import { useWrite } from '../lib/write.ts';
import { ProseBlock } from './desk-marks.tsx';
import { FixAlsoList, FixCards, FixHeadline } from './conflict-fix.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Conflict = ViewOf<'conflict'>;
type Acts = Exclude<ConflictDock, { readonly waits: string } | { readonly undo: string }>;
type UndoAct = Extract<ConflictDock, { readonly undo: string }>;

/** How sure a suggested fix is, as three steps and its words. */
export function SureMeter({ sure }: { readonly sure: keyof typeof SURE_STEPS }) {
  return (
    <span className="cf-sure">
      <span className="cf-steps" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <i key={n} className={n <= SURE_STEPS[sure] ? 'on' : undefined} />
        ))}
      </span>
      {SURE_WORDS[sure]}
    </span>
  );
}

function Note({ id, ask, onSend, busy, optional }: { readonly id: string; readonly ask: string; readonly onSend: (note: string) => void; readonly busy: boolean; readonly optional?: boolean | undefined }) {
  const [note, setNote] = useState('');
  const send = (e: FormEvent): void => {
    e.preventDefault();
    onSend(note);
  };
  return (
    <form className="cf-note" id={id} onSubmit={send}>
      <input className="field" name="note" maxLength={500} placeholder={ask} aria-label={ask} required={!optional} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn primary" disabled={busy}>
        Send
      </button>
    </form>
  );
}

function Ruling({ d }: { readonly d: Acts }) {
  const w = useWrite();
  const [open, setOpen] = useState<'decline' | 'none' | null>(null);
  const send = (body: Record<string, unknown>): void => void w.run('POST', d.api, body);
  // Read with the other challenges to its record, a ruling is for them all.
  const all = d.all ? { all: true } : {};
  const opener = (to: 'decline' | 'none', label: string) => (
    <button type="button" className="btn" aria-expanded={open === to} aria-controls={`cf-${to}`} onClick={() => setOpen(open === to ? null : to)}>
      {label}
    </button>
  );
  return (
    <div className="cf-dock" role="group" aria-label="Your ruling">
      <div className="cf-acts">
        {d.accept ? (
          <button type="button" className="btn primary" disabled={w.busy} onClick={() => send({ accept: true, ...all })}>
            {d.accept}
          </button>
        ) : null}
        {d.accept && d.alone ? (
          <button type="button" className="btn" disabled={w.busy} onClick={() => send({ accept: true })}>
            {d.alone}
          </button>
        ) : null}
        {d.decline ? opener('decline', d.decline.label) : null}
        {d.notConflict ? opener('none', d.none?.label ?? 'Not a conflict') : null}
        {d.other ? <span className="cf-other">Want a different fix? Ask your agent.</span> : null}
      </div>
      {open === 'decline' && d.decline ? <Note id="cf-decline" ask={d.decline.ask} busy={w.busy} onSend={(note) => send({ decline: note })} /> : null}
      {open === 'none' ? <Note id="cf-none" ask={d.none?.ask ?? 'Why do they not clash?'} busy={w.busy} optional={d.none?.optional} onSend={(note) => send({ none: note.trim(), ...all })} /> : null}
      <WriteError text={w.error} />
    </div>
  );
}

function Undo({ d }: { readonly d: UndoAct }) {
  const w = useWrite();
  return (
    <div className="cf-dock" role="group" aria-label="Undo">
      <div className="cf-acts">
        <button type="button" className="btn" disabled={w.busy} onClick={() => void w.run('POST', d.api, { undo: true })}>
          {d.undo}
        </button>
        <span className="cf-other">{d.says}</span>
      </div>
      <WriteError text={w.error} />
    </div>
  );
}

function Dock({ d }: { readonly d: ConflictDock }) {
  if ('undo' in d) return <Undo d={d} />;
  if ('waits' in d)
    return (
      <div className="cf-dock">
        <p className="cf-waits">
          <span>{d.waits}</span>
          {d.people.length ? d.people.map((p) => <PersonLine key={p} who={toWho(p)} />) : <span>nobody yet.</span>}
        </p>
      </div>
    );
  return <Ruling d={d} />;
}

function Outcome({ o }: { readonly o: NonNullable<Conflict['outcome']> }) {
  return (
    <div className={`cf-outcome${o.declined ? ' cf-declined' : ''}`}>
      <Icon name={o.declined ? 'warn' : 'check'} size={16} />
      <p>
        <span>{o.text}</span>
        {o.by ? <PersonLine who={toWho(o.by)} /> : null}
        {o.note ? <q>{o.note}</q> : null}
        {o.tail ? <span>{o.tail}</span> : null}
      </p>
    </div>
  );
}

export function ConflictView({ view: m }: { readonly view: Conflict }) {
  return (
    <article className="cf-page">
      <PageHeader
        tile={{ form: 'icon', icon: 'warn' }}
        above={<span className="cf-eyebrow">{m.eyebrow}</span>}
        title={<FixHeadline parts={m.headline} />}
        sub={[
          m.sure ? <SureMeter key="s" sure={m.sure} /> : null,
          <>
            Filed {m.filed.day}
            {m.filed.by ? ' by' : ''}
            {m.filed.by ? <PersonLine who={toWho(m.filed.by)} /> : null}
          </>,
          m.more ? (
            <a key="m" href={m.more.href}>
              {m.more.text}
            </a>
          ) : null,
        ]}
      />
      {m.moved ? <Alert tone="warn" closable={false}>{`A passage it quotes has changed: ${m.moved.join('; ')}.`}</Alert> : null}
      {m.outcome ? <Outcome o={m.outcome} /> : null}
      <section className="cf-sec">
        <h2>{m.fixTitle}</h2>
        <div className="cf-fix">
          <FixCards cards={m.cards} />
        </div>
        {m.also ? <FixAlsoList also={m.also} /> : null}
      </section>
      {m.sections.map((s) => (
        <section key={s.title} className={`cf-sec${s.against ? ' cf-against' : ''}`}>
          <h2>{s.title}</h2>
          <ProseBlock p={s.prose} className="cf-prose" />
        </section>
      ))}
      {m.dock ? <Dock d={m.dock} /> : null}
    </article>
  );
}
