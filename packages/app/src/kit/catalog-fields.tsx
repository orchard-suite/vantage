/**
 * A catalog action's form fields, as the hub draws them (`hub/src/catalog/form.ts`):
 * one line, several lines, a switch, or one value of a fixed list, each
 * starting from the value the action gives it. The approvals inbox and a
 * dashboard's Orrery action draw their forms with these.
 */
import type { FormField } from '../../../hub/src/catalog/form.ts';

export type CatalogInputs = Record<string, string | boolean>;

export function CatalogField({ f, id }: { readonly f: FormField; readonly id: string }) {
  const tip = f.hint ? { title: f.hint } : {};
  if (f.type === 'check')
    return (
      <label className="ap-in ap-check" htmlFor={id} {...tip}>
        <input type="checkbox" id={id} name={f.name} defaultChecked={f.start === true} />
        <span>{f.label}</span>
      </label>
    );
  const start = typeof f.start === 'string' ? f.start : undefined;
  return (
    <label className="ap-in" htmlFor={id} {...tip}>
      <span>{f.label}</span>
      {f.type === 'line' ? (
        <input className="field" id={id} name={f.name} maxLength={500} required={f.required} defaultValue={start} />
      ) : f.type === 'text' ? (
        <textarea className="field" id={id} name={f.name} rows={2} maxLength={2000} required={f.required} defaultValue={start} />
      ) : (
        <select className="field" id={id} name={f.name} required={f.required} defaultValue={start ?? ''}>
          {f.required && start !== undefined ? null : <option value="">{f.required ? 'Pick one' : 'None'}</option>}
          {(f.values ?? []).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
    </label>
  );
}

/** What a form holds: a switch as true or false, and every other field that is not empty. */
export function catalogInputs(form: HTMLFormElement, fields: readonly FormField[]): CatalogInputs {
  const out: CatalogInputs = {};
  for (const f of fields) {
    const el = form.elements.namedItem(f.name);
    if (el instanceof HTMLInputElement && f.type === 'check') out[f.name] = el.checked;
    else if (el && 'value' in el && typeof el.value === 'string' && el.value !== '') out[f.name] = el.value;
  }
  return out;
}
