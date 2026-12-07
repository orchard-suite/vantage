/**
 * What a card's acts need before they can land (VANR-392): one input for
 * each need the item does not meet yet, read from the move's `needs` in
 * the kind, shared by every act that needs it; and one line for each act
 * that still waits, so no button is pressed only to be refused.
 */
import type { Act, NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { missingOf } from '../../../hub/src/web/desk-stage-model.ts';
import type { NeedInput } from '../../../hub/src/desk/needs.ts';

/** Every input the acts need, once each, in the order the acts name them. */
function inputsOf(acts: readonly Act[]): NeedInput[] {
  const seen = new Map<string, NeedInput>();
  for (const a of acts) for (const i of a.needs?.inputs ?? []) if (!seen.has(i.need)) seen.set(i.need, i);
  return [...seen.values()];
}

function Field({ i, value, set }: { readonly i: NeedInput; readonly value: string; readonly set: (v: string) => void }) {
  const options = i.kind === 'owner' || i.kind === 'scope' ? i.options : i.kind === 'label' && i.type === 'choice' ? (i.choices ?? []).map((c) => ({ value: c, name: c })) : null;
  if (options)
    return (
      <select className="field" value={value} onChange={(e) => set(e.target.value)} aria-label={i.title}>
        <option value="">Choose</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.name}
          </option>
        ))}
      </select>
    );
  const type = i.kind === 'label' && i.type === 'date' ? 'date' : i.kind === 'label' && (i.type === 'number' || i.type === 'money') ? 'number' : 'text';
  return <input className="field" type={type} value={value} onChange={(e) => set(e.target.value)} aria-label={i.title} placeholder={i.kind === 'link' ? 'A key, such as SW-12' : ''} />;
}

/** The values an agent proposed for the acts' needs (VANR-391), filled in for the reader to change or send. */
export function suggestedValues(acts: readonly Act[]): NeedValues {
  return Object.fromEntries(inputsOf(acts).flatMap((i) => (i.suggested ? [[i.need, i.suggested.value]] : [])));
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
      {g.duplicate ? ` It looks like a repeat of ${g.duplicate}.` : ''}
      {g.unsure ? ` It could not tell: ${g.unsure}` : ''}
    </p>
  );
}

/** The inputs the card's acts need, each set once for every act that needs it. */
export function NeedFields({ acts, vals, set }: { readonly acts: readonly Act[]; readonly vals: NeedValues; readonly set: (need: string, v: string) => void }) {
  const inputs = inputsOf(acts);
  if (!inputs.length) return null;
  return (
    <fieldset className="sg-needs">
      <legend>What it needs first</legend>
      {inputs.map((i) => (
        <label key={i.need} className="sg-need">
          <span className="sg-nl">{i.title}</span>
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
export function NeedLines({ acts, vals, open, wordsSaid }: { readonly acts: readonly Act[]; readonly vals: NeedValues; readonly open: string; readonly wordsSaid: boolean }) {
  const lines = acts.flatMap((a) => {
    const m = missingOf(a, vals);
    if (m.elsewhere.length) return [`${a.label} needs ${m.elsewhere.join(', and ')}. ${open} to add it.`];
    if (m.inputs.length) return [`${a.label} needs ${m.inputs.join(', ')} set above.`];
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
