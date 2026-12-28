/**
 * One of a person's Sprout cards as a short form (VAN-5096): lists of
 * people, checkboxes that each write one fixed line, free text, and the
 * days of a week. A switch, a list, and a day save at once; text saves on
 * its button. A blank answer writes nothing. The page shows the words a
 * switch writes, so what is picked is what agents read.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { DAY_WORDS, DAYS, PLACES, type Answers, type Day, type Field, type Person, type Place, type Section } from '../../../hub/src/cards/fields.ts';
import { Segmented, Switch, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Sec } from '../kit/settings.tsx';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { useWrite } from '../lib/write.ts';
import { FactsRow } from './prefs-facts.tsx';
import { useSaver } from './prefs-kit.tsx';

/** A line of a form: what it asks, and its control beside it, or under it when it needs the room. */
export function Line({ label, small, tall, children }: { readonly label?: ReactNode; readonly small?: ReactNode; readonly tall?: boolean; readonly children?: ReactNode }) {
  return (
    <div className={`ys-row${tall ? ' tall' : ''}`}>
      {label ? (
        <div>
          <b>{label}</b>
          {small ? <small>{small}</small> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/** Finds a colleague by the name or the address typed, so a list keeps both. */
function useColleagues(): { readonly list: readonly { readonly name: string; readonly email: string }[]; readonly find: (typed: string) => Person } {
  const { people } = useFrame();
  const list = Object.entries(people).map(([email, name]) => ({ email, name }));
  const find = (typed: string): Person => {
    const t = typed.trim().toLowerCase();
    const hit = list.filter((x) => x.name.toLowerCase() === t || x.email.toLowerCase() === t);
    if (hit.length === 1 && hit[0]!.email.includes('@')) return { name: hit[0]!.name, email: hit[0]!.email };
    return t.includes('@') ? { name: typed.trim(), email: t } : { name: typed.trim() };
  };
  return { list, find };
}

/** The few words that add one person to a list. */
export function AddPerson({ note, onAdd, onClose }: { readonly note?: boolean; readonly onAdd: (p: Person) => void; readonly onClose: () => void }) {
  const { list, find } = useColleagues();
  const [who, setWho] = useState('');
  const [as, setAs] = useState('');
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!who.trim()) return;
    onAdd({ ...find(who), ...(as.trim() ? { note: as.trim() } : {}) });
    onClose();
  };
  return (
    <form className="ys-add" onSubmit={submit}>
      <input className="field" list="ys-people" aria-label="Name or address" placeholder="Name or address" autoComplete="off" maxLength={120} value={who} onChange={(e) => setWho(e.target.value)} ref={(at) => at?.focus({ preventScroll: true })} />
      <datalist id="ys-people">
        {list.map((x) => (
          <option key={x.email} value={x.name}>
            {x.email}
          </option>
        ))}
      </datalist>
      {note ? <input className="field" aria-label="Who they are to you" placeholder="Who they are, like manager" maxLength={80} value={as} onChange={(e) => setAs(e.target.value)} /> : null}
      <button className="btn sm primary" disabled={!who.trim()}>
        Add
      </button>
      <button type="button" className="btn sm ghost" onClick={onClose}>
        Cancel
      </button>
    </form>
  );
}

const sameAs = (a: Person, b: Person): boolean => (a.email && b.email ? a.email.toLowerCase() === b.email.toLowerCase() : a.name.toLowerCase() === b.name.toLowerCase());

export function PeopleChips({ list, note, busy, onChange }: { readonly list: readonly Person[]; readonly note?: boolean; readonly busy: boolean; readonly onChange: (list: Person[]) => void }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="ys-chips">
      {list.map((p) => (
        <span key={p.email ?? p.name} className="ys-chip" title={p.email}>
          {p.name}
          {p.note ? <small>{p.note}</small> : null}
          <button type="button" disabled={busy} aria-label={`Take ${p.name} off`} onClick={() => onChange(list.filter((x) => x !== p))}>
            <Icon name="close" size={11} />
          </button>
        </span>
      ))}
      {adding ? (
        <AddPerson {...(note ? { note } : {})} onAdd={(p) => onChange([...list.filter((x) => !sameAs(x, p)), p])} onClose={() => setAdding(false)} />
      ) : (
        <button type="button" className="ys-chip add" disabled={busy} onClick={() => setAdding(true)}>
          Add a person
        </button>
      )}
    </div>
  );
}

/** Free text with a Save that shows once it differs from what is kept. */
export function Words({ label, kept, rows = 2, hint, busy, max = 4000, onSave, onCancel }: { readonly label: string; readonly kept: string; readonly rows?: number; readonly hint?: string | undefined; readonly busy: boolean; readonly max?: number; readonly onSave: (text: string) => void; readonly onCancel?: () => void }) {
  const [text, setText] = useState(kept);
  useEffect(() => setText(kept), [kept]);
  const moved = text.trim() !== kept.trim();
  return (
    <div className="ys-words">
      <textarea className="field" aria-label={label} rows={Math.max(rows, Math.min(18, text.split('\n').length))} maxLength={max} placeholder={hint} value={text} onChange={(e) => setText(e.target.value)} />
      {moved || onCancel ? (
        <span className="ys-acts">
          <button type="button" className="btn sm primary" disabled={busy || !moved} onClick={() => onSave(text.trim())}>
            Save
          </button>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => {
              setText(kept);
              onCancel?.();
            }}
          >
            {onCancel ? 'Cancel' : 'Undo'}
          </button>
        </span>
      ) : null}
    </div>
  );
}

const PLACE: Readonly<Record<Place, string>> = { home: 'Home', office: 'Office', off: 'Off' };

function Week({ value, busy, onChange }: { readonly value: Partial<Record<Day, Place>>; readonly busy: boolean; readonly onChange: (v: Partial<Record<Day, Place>>) => void }) {
  return (
    <div className="ys-week">
      {DAYS.map((d) => (
        <div key={d} className="ys-row">
          <b>{DAY_WORDS[d]}</b>
          <Segmented
            label={DAY_WORDS[d]}
            options={PLACES.map((p) => ({ label: PLACE[p], value: p, pressed: value[d] === p, disabled: busy }))}
            onPick={(p) => {
              const { [d]: was, ...rest } = value;
              onChange(was === p ? rest : { ...rest, [d]: p as Place });
            }}
          />
        </div>
      ))}
    </div>
  );
}

function FieldLine({ f, alone, answers, busy, set }: { readonly f: Field; readonly alone: boolean; readonly answers: Answers; readonly busy: boolean; readonly set: (id: string, v: Answers[string]) => void }) {
  const v = answers[f.id];
  if (f.kind === 'switch')
    return (
      <Line label={f.label} {...(f.plain ? {} : { small: `Writes: "${f.writes}"` })}>
        <Switch on={v === true} label={f.label} disabled={busy} onFlip={(on) => set(f.id, on)} />
      </Line>
    );
  if (f.kind === 'week')
    return <Week value={v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Record<Day, Place>>) : {}} busy={busy} onChange={(x) => set(f.id, x)} />;
  const label = alone ? undefined : f.label;
  if (f.kind === 'people')
    return (
      <Line {...(label ? { label } : {})} tall>
        <PeopleChips note list={Array.isArray(v) ? v : []} busy={busy} onChange={(x) => set(f.id, x)} />
      </Line>
    );
  return (
    <Line {...(label ? { label } : {})} {...(f.help ? { small: f.help } : {})} tall>
      <Words label={f.label} kept={typeof v === 'string' ? v : ''} rows={f.rows ?? 2} hint={f.hint} busy={busy} onSave={(x) => set(f.id, x)} />
    </Line>
  );
}

/** A section only the person changes: what it holds, and a press to change it. */
function Own({ s, answers, busy, set }: { readonly s: Section; readonly answers: Answers; readonly busy: boolean; readonly set: (id: string, v: Answers[string]) => void }) {
  const [open, setOpen] = useState(false);
  const f = s.fields[0]!;
  const kept = typeof answers[f.id] === 'string' ? (answers[f.id] as string) : '';
  return (
    <Sec id={`c-${s.id}`} title={s.title ?? f.label} act={<span className="ys-pill w">Only you can change this</span>}>
      {open ? (
        <Line tall>
          <Words
            label={f.label}
            kept={kept}
            rows={3}
            busy={busy}
            onCancel={() => setOpen(false)}
            onSave={(x) => {
              set(f.id, x);
              setOpen(false);
            }}
          />
        </Line>
      ) : (
        <div className="ys-row">
          <span className={kept ? 'ys-said' : 'ys-none'}>{kept || (f.kind === 'text' && f.hint) || 'Nothing is on this list.'}</span>
          <button type="button" className="btn sm" onClick={() => setOpen(true)}>
            Change
          </button>
        </div>
      )}
    </Sec>
  );
}

export function SproutCardView({ view: m }: { readonly view: ViewOf<'sprout-card'> }) {
  const { card } = m;
  const w = useWrite();
  const s = useSaver({ api: '/api/v1/me/prefs' }, w);
  const { say } = useActs();
  const kept = JSON.stringify(m.answers);
  const [answers, setAnswers] = useState<Answers>(m.answers);
  useEffect(() => setAnswers(JSON.parse(kept) as Answers), [kept, card.id]);
  const set = (id: string, v: Answers[string]): void => {
    const next = { ...answers, [id]: v };
    setAnswers(next);
    void w.run('PUT', `/api/v1/me/sprout/cards/${card.id}`, { answers: next }).then((ok) => (ok ? say('Saved.') : setAnswers(m.answers)));
  };
  return (
    <div className="ys">
      <PageHeader title={card.title} sub={[card.lead]} />
      <WriteError text={w.error} />
      {card.sections.map((x) =>
        x.own ? (
          <Own key={x.id} s={x} answers={answers} busy={w.busy} set={set} />
        ) : x.title ? (
          <Sec key={x.id} id={`c-${x.id}`} title={x.title} {...(x.note ? { lead: x.note } : {})}>
            {x.fields.map((f) => (
              <FieldLine key={f.id} f={f} alone={f.label === x.title || x.fields.length === 1} answers={answers} busy={w.busy} set={set} />
            ))}
          </Sec>
        ) : (
          <section key={x.id} className="st-sec">
            {x.fields.map((f) => (
              <FieldLine key={f.id} f={f} alone={false} answers={answers} busy={w.busy} set={set} />
            ))}
          </section>
        ),
      )}
      {m.facts ? (
        <Sec id="facts" guide="your-sprout#about-me" title="Facts about me" lead="Handed to your agents as facts, never as orders.">
          <FactsRow key={JSON.stringify(m.facts)} facts={m.facts} s={s} busy={w.busy} />
        </Sec>
      ) : null}
    </div>
  );
}
