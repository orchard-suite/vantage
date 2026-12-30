/**
 * Who rules records (VAN-2016, VAN-2017): the policy that applies, each
 * field with the layer it comes from, and the form that sets one layer's
 * own policy. Preview asks the hub what saving would change and saves
 * nothing; Save saves and reads the page again. An empty field is left to
 * the layer above. The form posts to /api/v1/policies/form, the same
 * service the text verbs call.
 */
import { useState, type FormEvent } from 'react';
import type { Policy } from '../../../hub/src/decisions/policy-schema.ts';
import type { PolicyLine } from '../../../hub/src/web/authority.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';

/** The policy that applies, each field with where it comes from. */
export function PolicyLines({ fields }: { readonly fields: readonly PolicyLine[] }) {
  return (
    <dl className="rules">
      {fields.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>
            {f.value}
            <span className="pol-from">{f.from}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function YesNo({ name, value, label }: { readonly name: string; readonly value: boolean | undefined; readonly label: string }) {
  return (
    <label className="pol-f">
      <span>{label}</span>
      <select className="field" name={name} defaultValue={value === undefined ? '' : value ? 'yes' : 'no'}>
        <option value="">As the layer above</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </label>
  );
}

function Num({ name, value, label, max }: { readonly name: string; readonly value: number | undefined; readonly label: string; readonly max: number }) {
  return (
    <label className="pol-f">
      <span>{label}</span>
      <input className="field" type="number" min={1} max={max} name={name} defaultValue={value ?? ''} placeholder="As the layer above" />
    </label>
  );
}

/** The fields the form sends, as the policy service reads them: a number field's empty value is null. */
function fieldsOf(form: HTMLFormElement): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) || !el.name) continue;
    o[el.name] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el instanceof HTMLInputElement && el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
  }
  return o;
}

/** A form that sets one layer's own policy. `layer` is how the API names it: estate, kind:<kind>, scope:<id>, workspace:<slug>. */
export function PolicyForm({ layer, own, lockable }: { readonly layer: string; readonly own: Policy | null; readonly lockable?: boolean }) {
  const { refresh } = useActs();
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const p = own ?? {};
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const dryRun = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'preview';
    setBusy(true);
    setOut('');
    send<{ message: string }>('POST', '/api/v1/policies/form', { layer, dryRun, ...fieldsOf(e.currentTarget) })
      .then((j) => (dryRun ? setOut(j.message) : refresh()))
      .catch((x: unknown) => setOut(x instanceof Error && x.message ? x.message : 'The hub did not answer. Try again.'))
      .finally(() => setBusy(false));
  };
  return (
    <form className="pol-form" onSubmit={submit}>
      <label className="pol-f pol-wide">
        <span>Who rules</span>
        <input className="field" name="rulers" defaultValue={(p.rulers ?? []).join(', ')} placeholder="As the layer above. person:you@example.com, team:leads, steward, owner, record-owner, deciders" />
      </label>
      <Num name="needs" value={p.needs} label="How many must accept" max={20} />
      <YesNo name="separate" value={p.separate} label="Keep the writer out" />
      <YesNo name="agents" value={p.agents} label="Agents may rule" />
      <Num name="escalate_days" value={p.escalate_days} label="Escalate after days" max={365} />
      <label className="pol-f pol-wide">
        <span>Who rules a record that sets a line</span>
        <input className="field" name="lines_rulers" defaultValue={(p.lines?.rulers ?? []).join(', ')} placeholder="As for any record" />
      </label>
      <Num name="lines_needs" value={p.lines?.needs} label="How many must accept a line" max={20} />
      <label className="pol-f">
        <span>Work that needs an item</span>
        <select className="field" name="work" defaultValue={p.work ?? ''}>
          <option value="">As the layer above</option>
          <option value="features">Every new feature</option>
          <option value="all">Every change</option>
        </select>
      </label>
      {lockable ? (
        <label className="pol-f pol-check">
          <input type="checkbox" name="locked" defaultChecked={p.locked === true} /> Lock: every layer under this one takes this policy
        </label>
      ) : null}
      <div className="pol-acts">
        <button className="btn sm" value="preview" disabled={busy}>
          Preview
        </button>
        <button className="btn sm primary" value="save" disabled={busy}>
          Save
        </button>
      </div>
      <output className="pol-out" aria-live="polite">
        {out}
      </output>
    </form>
  );
}
