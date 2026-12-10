/**
 * Sprout's personas on the admin page (VAN-5046 point 4): each one's state,
 * the teams it is open to, its live version, its text, and every version
 * with what its check said. Each change is a write to the persona's own
 * address, so it is audited the same as an agent's.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PersonaRowModel } from '../../../hub/src/web/admin-sprout.ts';
import { useCall } from '../kit/settings.tsx';
import { AdmSec, GovTable } from '../kit/admin.tsx';
import { Restore, TextEditor } from './admin-sprout.tsx';

type Model = ViewOf<'admin-sprout'>;

/** The header that sets a persona's state and teams and keeps its text as it is. */
const header = (on: boolean, teams: readonly string[], text: string): string => `---\non: ${on}\nteams: [${teams.join(', ')}]\n---\n${text}`;

function State({ p, teams }: { readonly p: PersonaRowModel; readonly teams: Model['personas']['teams'] }) {
  const { busy, call } = useCall();
  const set = (on: boolean, open: readonly string[]): void =>
    void call('POST', '/api/v1/text/write', { writes: [{ address: p.text.address, text: header(on, open, p.text.text) }], message: `The ${p.name} persona's state, from the admin page` });
  return (
    <div className="spr-checks">
      <label>
        <input type="checkbox" checked={p.on} disabled={busy || p.isDefault} onChange={(e) => set(e.target.checked, p.teams)} /> On
      </label>
      {teams.length ? <small>Open to:</small> : null}
      {teams.map((t) => (
        <label key={t.slug}>
          <input type="checkbox" checked={p.teams.includes(t.slug)} disabled={busy} onChange={(e) => set(p.on, e.target.checked ? [...p.teams, t.slug] : p.teams.filter((x) => x !== t.slug))} /> {t.name}
        </label>
      ))}
      {teams.length ? <small>None ticked is everyone.</small> : null}
    </div>
  );
}

function MakeDefault({ name, settings }: { readonly name: string; readonly settings: string }) {
  const { busy, call } = useCall();
  const text = /^persona: .*$/m.test(settings) ? settings.replace(/^persona: .*$/m, `persona: ${name}`) : `${settings.trimEnd()}\npersona: ${name}\n`;
  return (
    <button className="btn sm ghost" type="button" disabled={busy} onClick={() => void call('POST', '/api/v1/text/write', { writes: [{ address: 'sprout', text }], message: `Make ${name} the default persona, from the admin page` }, { confirm: `Make ${name} the persona a new conversation follows when its person picked none?` })}>
      Make it the default
    </button>
  );
}

function Persona({ p, m }: { readonly p: PersonaRowModel; readonly m: Model }) {
  return (
    <section className="spr-persona" aria-label={`Persona ${p.name}`}>
      <h3>
        {p.name}
        <small>
          {p.on ? 'On' : 'Off'}, open to {p.open}. {p.live}.{p.isDefault ? " The organization's default." : ''}
        </small>
        <span className="sp" />
        {p.isDefault || !p.on ? null : <MakeDefault name={p.name} settings={m.settings.text} />}
      </h3>
      <State p={p} teams={m.personas.teams} />
      <TextEditor key={p.text.version} t={p.text} label={`The ${p.name} persona's instructions`} rows={6} hint="Plain words. A new text goes live when Sprout's evals pass on it under the organization's instructions." />
      <GovTable
        head={['Version', 'State', 'Saved', 'By', 'Its check', '']}
        none="No version yet."
        rows={p.history.map((h) => [String(h.version), h.live ? <b key="s">live</b> : h.state, h.at, h.by, h.said, h.live ? '' : <Restore key="r" address={p.text.address} version={h.version} what={`the ${p.name} persona's text`} />])}
      />
    </section>
  );
}

function AddPersona() {
  const [name, setName] = useState('');
  const { busy, call } = useCall();
  const ok = /^[a-z0-9][a-z0-9-]{0,39}$/.test(name);
  return (
    <div className="spr-acts spr-add">
      <input className="field" aria-label="A new persona's name" placeholder="A name, such as engineer" value={name} onChange={(e) => setName(e.target.value.toLowerCase())} />
      <button className="btn primary sm" type="button" disabled={busy || !ok} onClick={() => void call('POST', '/api/v1/text/write', { writes: [{ address: `instructions/persona/${name}`, text: '' }], message: `Make the ${name} persona, from the admin page` }).then((done) => done && setName(''))}>
        Add a persona
      </button>
      <small>Lower case letters, digits, and dashes.</small>
    </div>
  );
}

export function Personas({ m }: { readonly m: Model }) {
  return (
    <AdmSec id="h-personas" title="Personas" count={m.personas.rows.length} note="A persona is a set of instructions a person picks for a conversation, below the organization's and above each workspace's. Each text is checked by Sprout's evals before it goes live, and every version is kept.">
      <div className="spr-personas">
        {m.personas.rows.map((p) => (
          <Persona key={p.name} p={p} m={m} />
        ))}
      </div>
      <AddPersona />
    </AdmSec>
  );
}
