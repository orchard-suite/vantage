/**
 * The Sprout room (VAN-5042 point 19, VAN-5048 point 4), by tab: what it
 * runs on, may do, and how it is doing; its settings as a form with the text
 * one fold away; the instruction layers as one stack with the
 * organization's versions and checks; personas; the form people shape their
 * own Sprout with; tools and skills; and what
 * it did and cost. Each editor saves through the text API, so a change from here
 * is audited the same as an agent's.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SproutBar, SproutFact, SproutText, SproutUseRow } from '../../../hub/src/web/admin-sprout.ts';
import { SPROUT_NAME } from '../../../hub/src/sprout/contract.ts';
import { PageHeader } from '../kit/marks.tsx';
import { useCall } from '../kit/settings.tsx';
import { AdmSec, GovTable } from '../kit/admin.tsx';
import { Personas } from './admin-sprout-personas.tsx';
import { CardForm } from './admin-card-form.tsx';
import { SettingsForm } from './admin-sprout-form.tsx';
import { AgentsBody } from './admin-sprout-agents.tsx';
import { ToolsBody } from './tools.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';

type Model = ViewOf<'admin-sprout'>;

function Facts({ list }: { readonly list: readonly (SproutFact & { readonly source?: string })[] }) {
  return (
    <div className="spr-facts">
      {list.map((f) => (
        <div key={f.label} className={`spr-fact${f.tone ? ` ${f.tone}` : ''}`}>
          <small>{f.label}</small>
          <b>{f.value}</b>
          {f.note ? <span>{f.note}</span> : null}
          {f.source ? <span className="spr-source">From: {f.source}</span> : null}
        </div>
      ))}
    </div>
  );
}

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

function Bars({ bars, label }: { readonly bars: readonly SproutBar[]; readonly label: string }) {
  return (
    <>
      <div className="st-month st-month-links" role="img" aria-label={label}>
        {bars.map((b) => (
          <div key={b.label} title={b.title}>
            {b.href ? (
              <a href={b.href} aria-label={b.title} {...(b.current ? { 'aria-current': 'true' as const } : {})}>
                <i style={{ height: `${b.pct}%` }} />
              </a>
            ) : (
              <i style={{ height: `${b.pct}%` }} />
            )}
          </div>
        ))}
      </div>
      <div className="st-mlab">
        {bars.map((b) => (
          <span key={b.label}>{b.label}</span>
        ))}
      </div>
    </>
  );
}

const Spent = ({ row }: { readonly row: Pick<SproutUseRow, 'usd' | 'pct'> }) => (
  <span className="spr-spent">
    <span className="st-num">{row.usd}</span>
    <span className="st-meter" aria-hidden="true">
      <i style={{ width: `${row.pct}%` }} />
    </span>
  </span>
);

function UseTable({ title, head, rows, none }: { readonly title: string; readonly head: string; readonly rows: readonly SproutUseRow[]; readonly none: string }) {
  return (
    <div className="st-stack">
      <h3 className="st-hsec">{title}</h3>
      <GovTable
        head={[head, 'Turns', 'Tokens', 'Spent']}
        none={none}
        rows={rows.map((r) => [
          <b key="n">{r.name}</b>,
          r.turns,
          r.tokens,
          <Spent key="s" row={r} />,
        ])}
      />
    </div>
  );
}

function Use({ u }: { readonly u: Model['use'] }) {
  return (
    <AdmSec id="h-use" title="Use and spend" note={u.total}>
      <div className="use-nav">
        <a className="btn sm ghost" href={u.earlier}>
          Earlier
        </a>
        <b>{u.month}</b>
        {u.later ? (
          <a className="btn sm ghost" href={u.later}>
            Later
          </a>
        ) : null}
        <a className="btn sm" href={u.csv} download data-full>
          Download CSV
        </a>
      </div>
      <div className="st-cols">
        <div className="st-panel">
          <h3>
            By day<small>{u.month}</small>
          </h3>
          {u.days.length ? <Bars bars={u.days} label={`Dollars per day in ${u.month}`} /> : <p className="st-note">{u.none}</p>}
        </div>
        <div className="st-panel">
          <h3>
            By month<small>Pick one to read it</small>
          </h3>
          {u.months.length ? <Bars bars={u.months} label="Dollars per month" /> : <p className="st-note">{u.none}</p>}
        </div>
      </div>
      <div className="st-stack">
        <h3 className="st-hsec">The daily chief of staff, beside every other chat</h3>
        <GovTable
          head={['Chat', 'People', 'Turns', 'Tokens', 'Spent']}
          none={u.none}
          rows={u.byChat.map((r) => [<b key="n">{r.name}</b>, r.people, r.turns, r.tokens, <Spent key="s" row={r} />])}
        />
        <p className="st-note">{u.reminders}</p>
      </div>
      <div className="st-cols">
        <UseTable title="By person" head="Person" rows={u.byPerson} none={u.none} />
        <UseTable title="By space" head="Workspace" rows={u.byWorkspace} none={u.none} />
      </div>
      <div className="st-cols">
        <UseTable title="By model" head="Model" rows={u.byModel} none={u.none} />
        <div className="st-stack">
          <h3 className="st-hsec">By skill</h3>
          <GovTable
            head={['Skill', 'Loaded']}
            none={`No skill was loaded in ${u.month}.`}
            rows={u.bySkill.map((s) => [
              <code key="n">{s.name}</code>,
              <span key="u" className="spr-spent">
                <span className="st-num">{s.uses}</span>
                <span className="st-meter" aria-hidden="true">
                  <i style={{ width: `${s.pct}%` }} />
                </span>
              </span>,
            ])}
          />
        </div>
      </div>
      <div className="st-stack">
        <h3 className="st-hsec">Asked for, and nothing here makes it</h3>
        <GovTable
          head={['What it would have been', 'Asked']}
          none={`Nobody asked for a thing nothing here makes in ${u.month}.`}
          rows={u.missing.map((g) => [
            <span key="m">{g.makes}</span>,
            <span key="t" className="spr-spent">
              <span className="st-num">{g.times}</span>
              <span className="st-meter" aria-hidden="true">
                <i style={{ width: `${g.pct}%` }} />
              </span>
            </span>,
          ])}
        />
        <p className="st-note">Each is counted by the kind of thing alone, never by who asked or their words.</p>
      </div>
    </AdmSec>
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

function Overview({ m }: { readonly m: Model }) {
  return (
    <>
      <AdmSec id="h-measures" title="Measures" note="The six numbers Sprout is judged by. Each is counted from the hub's own records; none reads a conversation.">
        <Facts list={m.measures} />
      </AdmSec>
      <AdmSec id="h-health" title="Health" note="Sessions now, and the last 30 days.">
        <Facts list={m.health} />
      </AdmSec>
      <AdmSec id="h-runs" title="What it runs on">
        <Facts list={m.runs} />
      </AdmSec>
      <AdmSec id="h-powers" title="What it may do">
        <div className="st-cols">
          <div className="st-panel">
            <h3>It has</h3>
            <ul className="spr-list">
              {m.powers.has.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div className="st-panel">
            <h3>It lacks</h3>
            <ul className="spr-list">
              {m.powers.lacks.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        </div>
      </AdmSec>
    </>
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

export function AdminSprout({ view: m }: { readonly view: Model }) {
  return (
    <div className="adm spr">
      <PageHeader tile={{ form: 'icon', icon: 'bot' }} title="Sprout" />
      <ViewTabs label="Sprout" tabs={m.tabs} />
      {m.tab === 'overview' ? <Overview m={m} /> : null}
      {m.tab === 'settings' ? (
        <AdmSec id="h-settings" title="Settings" note="Saved into the text an agent reads at sprout, with what it was before in the audit log.">
          <SettingsForm key={m.form.version} f={m.form} />
          <details className="spr-raw">
            <summary>Edit as text</summary>
            <TextEditor key={m.settings.version} t={m.settings} label="Sprout's settings" rows={18} hint="YAML. A line that starts with # is the hub's note and is kept as it is." />
          </details>
        </AdmSec>
      ) : null}
      {m.tab === 'instructions' ? <Instructions m={m} /> : null}
      {m.tab === 'personas' ? <Personas m={m} /> : null}
      {m.tab === 'form' && m.cards ? <CardForm form={m.cards.form} org={m.cards.org} /> : null}
      {m.agentsPage ? <AgentsBody m={m.agentsPage} /> : null}
      {m.tab === 'tools' ? (
        <>
          {m.toolsPage ? <ToolsBody m={m.toolsPage} /> : null}
          <AdmSec id="h-skills" title="Skills" count={m.skills.rows.length} note={`${m.skills.source} ${m.skills.chief}`}>
            <GovTable
              head={['Skill', 'Where from', 'Last 30 days']}
              none={m.skills.none}
              rows={m.skills.rows.map((r) => [<code key="n">{r.name}</code>, r.line, r.uses])}
            />
          </AdmSec>
        </>
      ) : null}
      {m.tab === 'use' ? <Use u={m.use} /> : null}
    </div>
  );
}
