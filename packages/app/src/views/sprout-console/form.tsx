/** A short form of the Sprout section, opened under the part whose button it is: its fields, its one call, and what takes the thing away. */
import { useId, useState, type FormEvent } from 'react';
import type { Field, Form, Roster, Who, WhoKind } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { Switch } from '../../kit/controls.tsx';
import { Icon } from '../../kit/icon.tsx';
import { useDo } from './do.ts';

type Value = string | number | boolean | null | readonly string[] | readonly Who[];

function start(f: Field): Value {
  switch (f.kind) {
    case 'number': return f.value ?? null;
    case 'lines': return f.value.join('\n');
    case 'text':
    case 'date': return f.value ?? '';
    case 'person': return f.value?.ref ?? '';
    default: return f.value;
  }
}

/** What the call sends for a field: a list for lines and for people, and null for a number left empty. */
function sent(f: Field, v: Value): unknown {
  if (f.kind === 'lines') return String(v).split('\n').map((l) => l.trim()).filter(Boolean);
  if (f.kind === 'who') return (v as readonly Who[]).map((w) => w.ref);
  return typeof v === 'string' ? v.trim() : v;
}

const KIND: Readonly<Record<WhoKind, string>> = { wave: 'Wave', team: 'Team', person: 'Person', space: 'Space' };

/** Teams, waves, and people as chips, and one box that finds the next. */
function WhoField({ f, value, roster, onChange }: { readonly f: Extract<Field, { kind: 'who' }>; readonly value: readonly Who[]; readonly roster: Roster; readonly onChange: (v: readonly Who[]) => void }) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const all = f.from.flatMap((kind) => (roster[kind] ?? []).map((w) => ({ ...w, kind })));
  // Two of one name are told apart by what they are, or by their address.
  const called = (w: (typeof all)[number]): string => (all.some((x) => x.ref !== w.ref && x.name === w.name) ? `${w.name} (${w.kind === 'person' ? w.ref : KIND[w.kind].toLowerCase()})` : w.name);
  const left = all.filter((w) => !value.some((x) => x.ref === w.ref));
  const add = (text: string): void => {
    const t = text.trim().toLowerCase();
    const hit = left.find((w) => called(w).toLowerCase() === t || w.ref === t);
    if (!hit) return setTyped(text);
    onChange([...value, { ref: hit.ref, name: hit.name }]);
    setTyped('');
  };
  return (
    <div className="scn-field" role="group" aria-label={f.label}>
      <span>{f.label}</span>
      <span className="ys-chips">
        {value.map((w) => (
          <span key={w.ref} className="ys-chip">
            {w.name}
            <button type="button" aria-label={`Take away ${w.name}`} onClick={() => onChange(value.filter((x) => x.ref !== w.ref))}>
              <Icon name="close" size={11} />
            </button>
          </span>
        ))}
        {value.length ? null : <span className="scn-quiet">{f.none}</span>}
      </span>
      <input className="field" list={id} aria-label={`Add to ${f.label}`} placeholder={`Add a ${f.from.map((k) => KIND[k].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' or a $1')}`} autoComplete="off" value={typed} onChange={(e) => add(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add(typed))} />
      <datalist id={id}>
        {left.map((w) => (
          <option key={w.ref} value={called(w)}>
            {KIND[w.kind]}
          </option>
        ))}
      </datalist>
    </div>
  );
}

/** What tells two of one name apart: their address. */
const named = (all: readonly Who[], w: Who): string => (all.some((x) => x.ref !== w.ref && x.name === w.name) ? `${w.name} (${w.ref})` : w.name);

/** One person, typed or picked by name; the box says so while the name is nobody's. */
function PersonField({ f, roster, onChange }: { readonly f: Extract<Field, { kind: 'person' }>; readonly roster: Roster; readonly onChange: (v: string) => void }) {
  const id = useId();
  const all = roster.person ?? [];
  const [typed, setTyped] = useState(f.value ? named(all, f.value) : '');
  const pick = (box: HTMLInputElement): void => {
    const t = box.value.trim().toLowerCase();
    const hit = all.find((w) => named(all, w).toLowerCase() === t || w.ref === t);
    box.setCustomValidity(hit || !t ? '' : 'Pick a name from the list.');
    setTyped(box.value);
    onChange(hit?.ref ?? '');
  };
  return (
    <label className="scn-field">
      <span>{f.label}</span>
      <input className="field" list={id} placeholder={f.hint} autoComplete="off" required value={typed} onChange={(e) => pick(e.target)} />
      <datalist id={id}>
        {all.map((w) => (
          <option key={w.ref} value={named(all, w)} />
        ))}
      </datalist>
    </label>
  );
}

function FieldRow({ f, value, roster, onChange }: { readonly f: Field; readonly value: Value; readonly roster: Roster; readonly onChange: (v: Value) => void }) {
  if (f.kind === 'who') return <WhoField f={f} value={value as readonly Who[]} roster={roster} onChange={onChange} />;
  if (f.kind === 'person') return <PersonField f={f} roster={roster} onChange={onChange} />;
  if (f.kind === 'switch')
    return (
      <div className="scn-switch">
        <span>
          <b>{f.label}</b>
          {f.says ? <small>{f.says}</small> : null}
        </span>
        <Switch on={value === true} label={f.label} onFlip={onChange} />
      </div>
    );
  const text = value === null ? '' : String(value);
  return (
    <label className="scn-field">
      <span>{f.label}</span>
      {f.kind === 'choice' ? (
        <select className="field" value={text} onChange={(e) => onChange(e.target.value)}>
          {f.options.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      ) : f.kind === 'number' ? (
        <span className="scn-num">
          <input className="field" type="number" inputMode="decimal" min={f.min} max={f.max} step={f.step ?? 'any'} required={!f.none} value={text} placeholder={f.hint ?? (f.none ? 'No limit' : undefined)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
          {f.unit ? <span>{f.unit}</span> : null}
        </span>
      ) : f.kind === 'date' ? (
        <input className="field" type="date" value={text} onChange={(e) => onChange(e.target.value)} />
      ) : f.kind === 'lines' || (f.kind === 'text' && f.rows) ? (
        <textarea className="field" rows={f.rows ?? 3} placeholder={f.hint} {...(f.kind === 'text' ? { maxLength: f.max, required: f.needed } : {})} value={text} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="field" placeholder={f.hint} maxLength={f.max} required={f.needed} value={text} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export function ConsoleForm({ form, roster, onClose }: { readonly form: Form; readonly roster: Roster; readonly onClose: () => void }) {
  const { busy, run } = useDo();
  const [at, setAt] = useState<Readonly<Record<string, Value>>>(() => Object.fromEntries(form.fields.map((f) => [f.id, start(f)])));
  const save = (e: FormEvent): void => {
    e.preventDefault();
    const values = { ...form.base, ...Object.fromEntries(form.fields.map((f) => [f.id, sent(f, at[f.id] ?? null)])) };
    void run({ method: form.method, url: form.url, body: form.into ? { [form.into]: values } : values, ...(form.done ? { done: form.done } : {}) }).then((ok) => ok && onClose());
  };
  const { remove } = form;
  return (
    <form className="scn-form" onSubmit={save}>
      {form.says ? <p>{form.says}</p> : null}
      {form.fields.map((f) => (
        <FieldRow key={f.id} f={f} value={at[f.id] ?? null} roster={roster} onChange={(v) => setAt((x) => ({ ...x, [f.id]: v }))} />
      ))}
      <div className="scn-form-acts">
        <button className="btn sm primary" type="submit" disabled={busy}>
          {form.save}
        </button>
        <button className="btn sm ghost" type="button" onClick={onClose}>
          Cancel
        </button>
        {remove ? (
          <button className="btn sm ghost danger" type="button" disabled={busy} onClick={() => void run(remove).then((ok) => ok && onClose())}>
            {remove.label}
          </button>
        ) : null}
      </div>
    </form>
  );
}
