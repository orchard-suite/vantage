/**
 * What a card's acts need before they can land (VANR-392): one input for
 * each need the item does not meet yet, read from the move's `needs` in
 * the kind, shared by every act that needs it; and one line for each act
 * that still waits, so no button is pressed only to be refused. An act that
 * waits on its page is a line of what it needs, never a button (VANW-1492).
 */
import type { Act, NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { missingOf, NEW_WORK, waits } from '../../../hub/src/web/desk-stage-model.ts';
import { Icon } from '../kit/icon.tsx';
import type { NeedInput } from '../../../hub/src/desk/needs.ts';
import { useEffect, useId, useState } from 'react';
import { get } from '../lib/api.ts';

/** How many items the picker offers for what was typed. */
const PICK = 8;

/**
 * An item, found by its title: the reader types words, the list offers open
 * items whose title or body says them, each by its title with its key, and
 * the value sent is the key. A key typed whole is kept as it is.
 */
export function ItemPicker({ value, set, label, near }: { readonly value: string; readonly set: (v: string) => void; readonly label: string; readonly near?: { readonly key: string; readonly title: string } }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [found, setFound] = useState<readonly { readonly key: string; readonly title: string }[]>(near ? [near] : []);
  useEffect(() => {
    const q = text.trim();
    if (q.length < 3) return;
    const stop = new AbortController();
    const t = setTimeout(() => {
      get<{ readonly rows: readonly { readonly key: string; readonly title: string }[] }>(`/api/v1/items?q=${encodeURIComponent(q)}&open=true&fields=key,title&limit=${PICK}`, stop.signal)
        .then((r) => setFound(r.rows))
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [text]);
  const pick = (v: string): void => {
    setText(v);
    const hit = found.find((f) => f.key === v || `${f.title} (${f.key})` === v);
    // A ticket in another tracker or on another hub is named as its connector reads it (VAN-3027).
    set(hit ? hit.key : /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(v.trim()) ? v.trim().toUpperCase() : /^ticket:\S+#\S+$/.test(v.trim()) ? v.trim() : '');
  };
  return (
    <>
      <input className="field" type="search" list={id} value={text} onChange={(e) => pick(e.target.value)} aria-label={label} placeholder="Type words from its title" autoComplete="off" />
      <datalist id={id}>
        {found.map((f) => (
          <option key={f.key} value={`${f.title} (${f.key})`} />
        ))}
      </datalist>
    </>
  );
}

/** Every input the acts need, once each, in the order the acts name them. */
function inputsOf(acts: readonly Act[]): NeedInput[] {
  const seen = new Map<string, NeedInput>();
  for (const a of acts) for (const i of a.needs?.inputs ?? []) if (!seen.has(i.need)) seen.set(i.need, i);
  return [...seen.values()];
}

/** One field, drawn as what it holds. */
export function Field({ i, value, set }: { readonly i: NeedInput; readonly value: string; readonly set: (v: string) => void }) {
  if (i.kind === 'criteria') return <textarea className="field" rows={3} value={value} onChange={(e) => set(e.target.value)} aria-label={i.title} placeholder="One line for each thing that must be true when it is done" />;
  const options = i.kind === 'owner' || i.kind === 'scope' ? i.options : i.kind === 'label' && i.type === 'choice' ? (i.choices ?? []).map((c) => ({ value: c, name: c })) : null;
  if (options)
    return (
      <select className="field" value={value} onChange={(e) => set(e.target.value)} aria-label={i.title}>
        <option value="">{i.optional ? 'None' : 'Choose'}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.name}
          </option>
        ))}
      </select>
    );
  if (i.kind === 'link') return <ItemPicker value={value} set={set} label={i.title} />;
  if (i.kind === 'work') return <WorkField i={i} value={value} set={set} />;
  const type = i.kind === 'label' && i.type === 'date' ? 'date' : i.kind === 'label' && (i.type === 'number' || i.type === 'money') ? 'number' : 'text';
  return <input className="field" type={type} value={value} onChange={(e) => set(e.target.value)} aria-label={i.title} />;
}

/** The choice that names work that exists, in place of filing new work. */
const EXISTS = 'exists';

/** The work a request becomes (VAN-3155): new work of a kind its space keeps, or work that exists, by its title or key. */
export function WorkField({ i, value, set }: { readonly i: Extract<NeedInput, { kind: 'work' }>; readonly value: string; readonly set: (v: string) => void }) {
  const [mode, setMode] = useState(value === '' || value.startsWith(NEW_WORK) ? value : EXISTS);
  const pick = (v: string): void => {
    setMode(v);
    set(v === EXISTS ? '' : v);
  };
  return (
    <>
      <select className="field" value={mode} onChange={(e) => pick(e.target.value)} aria-label={i.title}>
        <option value="">Choose</option>
        {i.kinds.map((k) => (
          <option key={k.value} value={`${NEW_WORK}${k.value}`}>
            File it as new {k.name}
          </option>
        ))}
        <option value={EXISTS}>Name work that exists</option>
      </select>
      {mode === EXISTS ? <ItemPicker value={value} set={set} label="The work that exists" /> : null}
    </>
  );
}

/** What the inputs start from: the value an agent proposed (VANR-391), else what the item holds, for the reader to change or send. */
export function suggestedValues(acts: readonly Act[]): NeedValues {
  return Object.fromEntries(inputsOf(acts).flatMap((i) => ((i.suggested?.value ?? i.value) !== undefined ? [[i.need, (i.suggested?.value ?? i.value)!]] : [])));
}

/** The note the agent wrote for the act it picked, which the note box starts with (VAN-3134). */
export function suggestedNote(acts: readonly Act[]): string {
  return acts.find((a) => a.needs?.suggestion?.note)?.needs?.suggestion?.note ?? '';
}

/** Who proposed the values or picked the act, the item it may repeat, and what it could not tell. */
export function SuggestionLines({ acts }: { readonly acts: readonly Act[] }) {
  const a = acts.find((x) => x.needs?.suggestion);
  const g = a?.needs?.suggestion;
  if (!a || !g) return null;
  const filled = a.needs!.inputs.some((i) => i.suggested);
  return (
    <p className="sg-sug">
      {filled ? `${g.by} filled these in. Change any of them, or send it as it is.` : `${g.by} picks ${a.label}.${g.note ? ' Its reasons are in the note.' : ''}`}
      {g.unsure ? ` It could not tell: ${g.unsure}` : ''}
    </p>
  );
}

/** The inputs the card's acts need, each set once for every act that needs it. */
export function NeedFields({ acts, vals, set, title }: { readonly acts: readonly Act[]; readonly vals: NeedValues; readonly set: (need: string, v: string) => void; readonly title?: string }) {
  const inputs = inputsOf(acts);
  if (!inputs.length) return null;
  return (
    <fieldset className="sg-needs">
      <legend>{title ?? (inputs.every((i) => i.optional) ? 'What to fill in with it' : 'What it needs first')}</legend>
      {inputs.map((i) => (
        <label key={i.need} className="sg-need">
          <span className="sg-nl">{i.optional ? `${i.title} (optional)` : i.title}</span>
          <Field i={i} value={vals[i.need] ?? ''} set={(v) => set(i.need, v)} />
          {i.suggested?.why ? <span className="sg-nwhy">{i.suggested.why}</span> : null}
        </label>
      ))}
    </fieldset>
  );
}

/** Whether an act can be pressed with what is filled in. */
export const ready = (a: Act, vals: NeedValues): boolean => {
  const m = missingOf(a, vals);
  return !m.inputs.length && !m.elsewhere.length;
};

/**
 * One line for each act that still waits, saying what it waits on. An act
 * that waits for words says so here unless the note box's own label does.
 */
export function NeedLines({ acts, vals, wordsSaid }: { readonly acts: readonly Act[]; readonly vals: NeedValues; readonly wordsSaid: boolean }) {
  const lines = acts.flatMap((a) => {
    const m = missingOf(a, vals);
    if (m.inputs.length) return [`${a.label} needs ${m.inputs.join(', and ')} first.`];
    if (a.needsNote && !wordsSaid) return [`${a.label} needs a note first.`];
    return [];
  });
  if (!lines.length) return null;
  return (
    <ul className="sg-wait">
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

/**
 * Each act that waits on its page, as a line: where it leads, what it
 * still needs, and what the item has already. The act the card leads with
 * reads as the step after the fix.
 */
export function WaitLines({ acts, lead }: { readonly acts: readonly Act[]; readonly lead: Act | undefined }) {
  const waiting = acts.filter(waits);
  if (!waiting.length) return null;
  return (
    <ul className="sg-then" aria-label="Waits on its page">
      {waiting.map((a) => (
        <li key={a.label}>
          <span className="sg-then-act">
            {a === lead ? 'Then: ' : ''}
            <b>{a.label}</b> {a.result ?? ''}
          </span>
          {a.needs!.elsewhere.map((e) => (
            <span key={e.need} className="sg-then-need" title={e.words}>
              <Icon name="close" size={11} />
              {e.short}
            </span>
          ))}
          {a.needs!.inputs.filter((i) => !i.optional).map((i) => (
            <span key={i.need} className="sg-then-need">
              <Icon name="close" size={11} />
              {i.title.toLowerCase()}
            </span>
          ))}
          {a.needs!.met.map((m) => (
            <span key={m} className="sg-then-need met">
              <Icon name="check" size={11} />
              {m}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
