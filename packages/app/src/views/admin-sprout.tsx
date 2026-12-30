/**
 * The pages under a page of the Sprout section (VAN-5021 point 19), where a
 * part of Sprout is changed whole: its settings as a form with the text one
 * fold away, the organization's instructions with their versions, the
 * personas, the form people shape their own Sprout with, every tool, who may
 * use each agent, where skills come from, and what one conversation reads.
 * Each editor saves through the text API, so a change from here is audited
 * the same as an agent's.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SproutText } from '../../../hub/src/web/admin-sprout.ts';
import { SPROUT_PAGE_NAME, SPROUT_UNDER, sproutHref, type SproutPage, type SproutUnder } from '../../../hub/src/web/sprout-paths.ts';
import { SPROUT_NAME } from '../../../hub/src/sprout/contract.ts';
import { PageHeader } from '../kit/marks.tsx';
import { useCall } from '../kit/settings.tsx';
import { AdmSec, GovTable } from '../kit/admin.tsx';
import { Personas } from './admin-sprout-personas.tsx';
import { CardForm } from './admin-card-form.tsx';
import { SettingsForm } from './admin-sprout-form.tsx';
import { AgentsBody } from './admin-sprout-agents.tsx';
import { ToolsBody } from './tools.tsx';
import { ReadsBody } from './your-sprout.tsx';

type Model = ViewOf<'admin-sprout'>;

/**
 * A text at its address, edited whole and saved through the text API. A
 * persona's text also holds what Sprout goes by in it: `called`, empty for
 * Sprout, saved with the text as one version.
 */
export function TextEditor({ t, label, rows, hint, called }: { readonly t: SproutText; readonly label: string; readonly rows: number; readonly hint: string; readonly called?: string }) {
  const [text, setText] = useState(t.text);
  const [name, setName] = useState(called ?? '');
  const same = text === t.text && name.trim() === (called ?? '');
  const { busy, call } = useCall();
  const save = (): void => void call('POST', '/api/v1/text/write', { writes: [{ address: t.address, text: called === undefined ? text : `---\ncalled: ${JSON.stringify(name.trim())}\n---\n${text}` }], message: `${label}, from the admin page` });
  return (
    <div className="spr-text">
      {called === undefined ? null : (
        <label className="spr-called">
          <span>Goes by</span>
          <input className="field" maxLength={40} placeholder={SPROUT_NAME} value={name} onChange={(e) => setName(e.target.value)} />
          <small>The name it hears and says in a conversation. Empty is Sprout.</small>
        </label>
      )}
      <textarea className="field" aria-label={label} rows={rows} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="spr-acts">
        <small>
          {hint} At <code>{t.address}</code>.
        </small>
        <span className="sp" />
        <button className="btn sm ghost" type="button" disabled={busy || same} onClick={() => (setText(t.text), setName(called ?? ''))}>
          Undo
        </button>
        <button className="btn primary sm" type="button" disabled={busy || same} onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}

/** Goes back to an earlier version of the layer at `address`, in one act. */
export function Restore({ address, version, what }: { readonly address: string; readonly version: number; readonly what: string }) {
  const { busy, call } = useCall();
  return (
    <button className="btn sm ghost" type="button" disabled={busy} onClick={() => void call('POST', '/api/v1/text/write', { writes: [{ address, text: `---\nrestore: ${version}\n---\n` }], message: `Go back to version ${version}` }, { confirm: `Make version ${version} ${what} again?` })}>
      Go back to it
    </button>
  );
}

function Stack({ list }: { readonly list: Model['stack'] }) {
  return (
    <ol className="spr-stack">
      {list.map((l) => (
        <li key={l.id} className={`spr-layer${l.tone ? ` ${l.tone}` : ''}`}>
          <span className="spr-layer-name">
            <b>{l.href ? <a href={l.href}>{l.title}</a> : l.title}</b>
            <small>{l.who}</small>
          </span>
          <span className="spr-layer-ver">{l.version}</span>
          <span className="spr-layer-reach">{l.reach}</span>
        </li>
      ))}
    </ol>
  );
}

function Instructions({ m }: { readonly m: Model }) {
  const l = m.layer;
  return (
    <>
      <AdmSec id="h-stack" title="What every conversation follows" note="Top to bottom: a layer below adds to the ones above it and never lifts their rules.">
        <Stack list={m.stack} />
      </AdmSec>
      <AdmSec id="h-layer" title="The organization's instructions" note="Below Sprout's own rules and above each persona's, space's, and person's. A saved text is live at once, from the next conversation that opens.">
        <TextEditor key={l.version} t={l} label="The organization's instructions" rows={10} hint="Plain words. Empty is none." />
        <GovTable
          head={['Version', 'State', 'Saved', 'By', '']}
          none="No version yet."
          rows={l.history.map((h) => [String(h.version), h.live ? <b key="s">live</b> : h.state, h.at, h.by, h.live ? '' : <Restore key="r" address="instructions" version={h.version} what="the estate's instructions" />])}
        />
      </AdmSec>
    </>
  );
}

function Skills({ m }: { readonly m: Model }) {
  return (
    <AdmSec id="h-skills" title="Skills" count={m.skills.rows.length} note={`${m.skills.source} ${m.skills.chief}`}>
      <GovTable head={['Skill', 'Where from', 'Last 30 days']} none={m.skills.none} rows={m.skills.rows.map((r) => [<code key="n">{r.name}</code>, r.line, r.uses])} />
    </AdmSec>
  );
}

function Settings({ m }: { readonly m: Model }) {
  return (
    <AdmSec id="h-settings" title="Settings" note="Saved into the text an agent reads at sprout, with what it was before in the audit log.">
      <SettingsForm key={m.form.version} f={m.form} />
      <details className="spr-raw">
        <summary>Edit as text</summary>
        <TextEditor key={m.settings.version} t={m.settings} label="Sprout's settings" rows={18} hint="YAML. A line that starts with # is the hub's note and is kept as it is." />
      </details>
    </AdmSec>
  );
}

function Body({ m }: { readonly m: Model }) {
  switch (m.under) {
    case 'voice/personas': return <Personas m={m} />;
    case 'voice/form': return m.cards ? <CardForm form={m.cards.form} org={m.cards.org} /> : null;
    case 'voice/words': return <Instructions m={m} />;
    case 'voice/reads': return m.reads ? <ReadsBody m={m.reads} /> : null;
    case 'apps/all': return m.toolsPage ? <ToolsBody m={m.toolsPage} /> : null;
    case 'agents/all': return m.agentsPage ? <AgentsBody m={m.agentsPage} /> : null;
    case 'agents/skills': return <Skills m={m} />;
    case 'models/text': return <Settings m={m} />;
  }
}

/** The page each sits under, which its head links back to. */
const parentOf = (under: SproutUnder): SproutPage => under.split('/')[0] as SproutPage;

export function AdminSprout({ view: m }: { readonly view: Model }) {
  const parent = parentOf(m.under);
  return (
    <div className="adm spr">
      <PageHeader above={<a href={sproutHref(parent)}>{SPROUT_PAGE_NAME[parent]}</a>} title={SPROUT_UNDER[m.under]} />
      <Body m={m} />
    </div>
  );
}
