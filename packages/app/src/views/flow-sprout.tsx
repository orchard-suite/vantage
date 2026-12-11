/**
 * Sprout's work at each step of a kind, on its flow page (VAN-5043 point
 * 7): the step's button, and how this program does the step. It is the
 * kind's configuration, saved into the kind's document as a new version,
 * never a page a reader takes for an ordinary document. An author edits
 * it; anyone else reads it.
 */
import { useState } from 'react';
import type { SproutStep, SproutStepsModel } from '../../../hub/src/web/flow-page.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';

const stepApi = (address: string, state: string): string => `/api/v1/kinds/${encodeURIComponent(address.replace('/', ':'))}/sprout/${encodeURIComponent(state)}`;

function Step({ s, address, version, author }: { readonly s: SproutStep; readonly address: string; readonly version: string | null; readonly author: boolean }) {
  const w = useWrite();
  const [button, setButton] = useState(s.button);
  const [text, setText] = useState(s.instructions);
  const edits = author && version !== null;
  const changed = button !== s.button || text !== s.instructions;
  return (
    <div className="st-row fl-sprout-step">
      <div className="st-lab">
        <b>{s.step}</b>
        {s.ends ? <small>{s.ends}</small> : null}
      </div>
      <label className="fl-field">
        <span className="caps">Button</span>
        <input className="field" value={button} maxLength={40} disabled={!edits} onChange={(e) => setButton(e.target.value)} />
      </label>
      <label className="fl-field">
        <span className="caps">How Sprout does this step here</span>
        <textarea className="field" rows={6} maxLength={4000} value={text} disabled={!edits} placeholder={s.guide ? `Empty: Sprout reads the guide's topic ${s.guide}.` : 'Empty: Sprout has only the step itself to go on.'} onChange={(e) => setText(e.target.value)} />
      </label>
      {edits ? (
        <div className="fl-sprout-save">
          <small>Saving writes a new version of this work type. Its items' buttons use it at once.</small>
          <button className="btn primary sm" type="button" disabled={w.busy || !changed} onClick={() => void w.run('PUT', stepApi(address, s.state), { button, instructions: text, expectedVersion: version })}>
            Save
          </button>
        </div>
      ) : null}
      <WriteError text={w.error} />
    </div>
  );
}

export function SproutSteps({ m }: { readonly m: SproutStepsModel }) {
  return (
    <section className="st-sec fl-sprout" aria-labelledby="fl-sprout">
      <div className="st-h">
        <h2 id="fl-sprout">Sprout on each step</h2>
        <p>
          A step a person does has a button on its items that does the step with Sprout. Sprout opens on the item, speaks first, and follows what you write here.
          {m.version === null ? ' This work type ships with the hub; a work type built on it sets its own.' : ''}
        </p>
      </div>
      {m.steps.map((s) => (
        <Step key={`${s.state}:${m.version ?? ''}`} s={s} address={m.address} version={m.version} author={m.author} />
      ))}
    </section>
  );
}
