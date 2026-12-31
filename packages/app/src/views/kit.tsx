/**
 * The interface kit at /kit: every part of the kit on one page, in the
 * reader's theme, so a change to packages/render/src/kit.ts can be checked
 * by eye and by screenshot. It mirrors the Components board of the design
 * canvas. The switches, segments, chips, tabs, and steps work; nothing is
 * saved.
 */
import { AgentLine, PageHeader, PersonLine } from '../kit/marks.tsx';
import { Alert } from '../kit/alert.tsx';
import { useState, type ReactNode } from 'react';
import { markSvg } from '../../../render/src/kit.ts';
import { Segmented, Switch } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

const FAMILIES = ['slate', 'blue', 'violet', 'emerald', 'amber', 'red', 'teal', 'pink'];
const MARK = markSvg(24, 'km');

function Panel({ id, title, hint, wide, children }: { readonly id: string; readonly title: string; readonly hint?: string; readonly wide?: boolean; readonly children: ReactNode }) {
  return (
    <section className={`k-panel${wide ? ' k-wide' : ''}`} aria-labelledby={`k-${id}`}>
      <div className="k-ph">
        <h2 id={`k-${id}`}>{title}</h2>
        {hint ? <span className="f-hint">{hint}</span> : null}
      </div>
      {children}
    </section>
  );
}

const ADA = { id: 'kit-ada', name: 'Ada Example' };
const LAPTOP = { on: 'computer', text: 'laptop-1, in T3 Code' } as const;

/** Who did it: a person by hand, their agent with its AI on the corner, one whose AI nothing says, and a background job. */
function WhoDidIt() {
  return (
    <>
      <PersonLine who={ADA} size="row" />
      <AgentLine a={{ label: 'shop-tools', person: ADA, ai: 'claude', place: LAPTOP }} live />
      <AgentLine a={{ label: 'shop-tools', person: ADA, ai: 'openai', place: LAPTOP }} />
      <AgentLine a={{ label: 'shop-tools', person: ADA, place: LAPTOP }} />
      <AgentLine a={{ label: 'close-shipped', job: 'Close shipped', place: { on: 'server', text: 'Graft sandbox' } }} />
    </>
  );
}

function Buttons() {
  return (
    <>
      <div className="k-line">
        <button className="btn primary" type="button">Share</button>
        <button className="btn" type="button">Export</button>
        <button className="btn soft" type="button">Walk through</button>
        <button className="btn ghost" type="button">Cancel</button>
        <button className="btn danger" type="button">Delete diagram</button>
      </div>
      <div className="k-line">
        <button className="btn primary" type="button"><Icon name="plus" />New diagram</button>
        <button className="btn" type="button"><Icon name="import" />Import</button>
        <button className="btn icon" type="button" aria-label="More"><Icon name="more" /></button>
        <button className="btn ghost icon" type="button" aria-label="Zoom in"><Icon name="plus" /></button>
        <span className="split">
          <button className="btn primary" type="button">New diagram</button>
          <button className="btn primary" type="button" aria-label="More ways to start"><Icon name="chevron" size={12} /></button>
        </span>
      </div>
      <div className="k-line">
        <button className="btn primary sm" type="button">Small</button>
        <button className="btn primary" type="button">Default</button>
        <button className="btn primary lg" type="button">Large</button>
        <button className="btn primary" type="button" aria-busy="true"><span className="spinner" aria-hidden="true" />Saving</button>
        <button className="btn" type="button" disabled>Disabled</button>
      </div>
    </>
  );
}

function Fields() {
  return (
    <>
      <div className="k-two">
        <div className="f-row"><label className="f-label" htmlFor="k-f1">Diagram name</label><input id="k-f1" className="field" placeholder="Coffee shop ordering" /><span className="f-hint">Shown in the hub and on exports</span></div>
        <div className="f-row"><label className="f-label" htmlFor="k-f2">View id</label><input id="k-f2" className="field mono" defaultValue="requests" /><span className="f-hint">Lowercase, used in links</span></div>
        <div className="f-row"><label className="f-label" htmlFor="k-f3">Passcode</label><input id="k-f3" className="field" defaultValue="abc" aria-invalid="true" aria-describedby="k-f3e" /><span id="k-f3e" className="f-error"><Icon name="error" size={13} />Use at least 6 characters</span></div>
        <div className="f-row"><label className="f-label" htmlFor="k-f4">Space</label><select id="k-f4" className="field"><option>Platform Engineering</option><option>Your space</option></select></div>
      </div>
      <label className="well"><Icon name="search" /><span className="sr-only">Search</span><input type="search" placeholder="Search diagrams, boxes, facts and questions" /><kbd>Ctrl K</kbd></label>
      <div className="f-row"><label className="f-label" htmlFor="k-f5">Steer</label><textarea id="k-f5" className="field" rows={2} placeholder="Put the stores on the right and keep Stripe next to the worker" /></div>
    </>
  );
}

function SwitchRow({ id, label, note, start }: { readonly id: string; readonly label: string; readonly note: string; readonly start: boolean }) {
  const [on, setOn] = useState(start);
  return (
    <div className="k-row">
      <span className="k-col"><span id={id} className="k-strong">{label}</span><span className="f-hint">{note}</span></span>
      <Switch on={on} label={label} onFlip={setOn} />
    </div>
  );
}

const CHIPS = [['blue', 'Apps', true], ['emerald', 'Data', false], ['teal', 'Edge', false], ['violet', 'Outside', true]] as const;

function Choices() {
  const [theme, setTheme] = useState('Light');
  const [detail, setDetail] = useState(1);
  const [chips, setChips] = useState<readonly boolean[]>(CHIPS.map((c) => c[2]));
  return (
    <>
      <div className="k-two">
        <fieldset className="k-set">
          <legend className="caps">Checkbox</legend>
          <label className="choice"><input type="checkbox" className="check" defaultChecked />Include legend</label>
          <label className="choice"><input type="checkbox" className="check" />Show resolved comments</label>
          <label className="choice"><input type="checkbox" className="check" ref={(c) => void (c && (c.indeterminate = true))} />Select all, 3 of 6</label>
        </fieldset>
        <fieldset className="k-set">
          <legend className="caps">Radio</legend>
          <label className="choice"><input type="radio" name="k-r" className="radio" defaultChecked />Let Vantage lay it out</label>
          <label className="choice"><input type="radio" name="k-r" className="radio" />Keep where things are</label>
        </fieldset>
      </div>
      <div>
        <SwitchRow id="k-s1" label="Live reload" note="Redraw when the file is saved" start />
        <SwitchRow id="k-s2" label="Tell me about drift" note="A note when a source finds changes" start={false} />
      </div>
      <div className="k-line">
        <Segmented label="Theme" options={['Light', 'Dark', 'Match system'].map((l) => ({ label: l, value: l, pressed: theme === l }))} onPick={setTheme} />
        <div className="k-detail" role="group" aria-label="Detail">
          <span className="caps">Detail</span>
          <span className="steps">
            {['Names only', 'Names and subtitles', 'Everything'].map((l, i) => (
              <button key={l} type="button" className={i <= detail ? 'on' : undefined} aria-label={l} onClick={() => setDetail(i)} />
            ))}
          </span>
        </div>
      </div>
      <div className="k-line">
        {CHIPS.map(([fam, label], i) => (
          <button key={label} type="button" className={`chip fam-${fam}`} aria-pressed={chips[i]} onClick={() => setChips(chips.map((c, j) => (j === i ? !c : c)))}>
            <span className="dot" />
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

function Status() {
  return (
    <>
      <div className="k-line"><span className="pill ok">Clean render</span><span className="pill warn">2 drifted</span><span className="pill bad">1 broken ref</span><span className="pill info busy">Rendering</span><span className="pill">Draft</span></div>
      <div className="k-line"><span className="count">3</span><span className="tally">12 views</span><span className="more">+3 more</span><kbd>/</kbd><kbd>P</kbd><kbd>Ctrl K</kbd><span className="id">sub-shop-prod</span></div>
      <div className="f-row">
        <span className="caps">Families, for meaning a legend can teach</span>
        <div className="k-line">
          {FAMILIES.map((f) => (
            <span key={f} className={`swatch fam-${f}`}>{f[0]!.toUpperCase() + f.slice(1)}</span>
          ))}
        </div>
      </div>
      <div className="k-line"><span className="avatars"><span className="avatar here fam-amber">AE</span><span className="avatar here fam-teal">NK</span><span className="avatar fam-violet">DR</span><span className="avatar">+3</span></span><span className="f-hint">A ring means here right now</span></div>
    </>
  );
}

function Nav() {
  const [tab, setTab] = useState('Diagrams');
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Example tabs">
        {['Diagrams', 'Sources', 'Publications', 'Members'].map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <div className="k-two">
        <nav className="nav k-box" aria-label="Example sidebar">
          <a href="#kit" aria-current="page"><Icon name="home" />Home</a>
          <a href="#kit"><Icon name="clock" />Recent</a>
          <a href="#kit"><Icon name="star" />Starred<span className="n">2</span></a>
        </nav>
        <div className="k-col k-gap">
          <nav className="crumbs" aria-label="Breadcrumb example"><a href="#kit">Home</a><Icon name="right" size={12} /><a href="#kit">Platform</a><Icon name="right" size={12} /><span aria-current="page">Beacon</span></nav>
          <div className="k-line"><button className="btn sm ghost icon" type="button" aria-label="Previous page"><Icon name="left" size={14} /></button><span className="mono k-muted">3 of 4</span><button className="btn sm ghost icon" type="button" aria-label="Next page"><Icon name="right" size={14} /></button></div>
          <a className="link" href="#kit">A link in running text</a>
        </div>
      </div>
    </>
  );
}

function Overlays() {
  return (
    <div className="k-line k-top">
      <div className="menu" role="menu" aria-label="Diagram actions">
        <button type="button" role="menuitem"><Icon name="play" size={15} />Present<span className="k">P</span></button>
        <button type="button" role="menuitem"><Icon name="export" size={15} />Export<span className="k">Ctrl E</span></button>
        <button type="button" role="menuitem"><Icon name="copy" size={15} />Duplicate</button>
        <button type="button" role="menuitem"><Icon name="code" size={15} />Open the YAML</button>
        <div role="separator" />
        <button type="button" role="menuitem" className="bad"><Icon name="trash" size={15} />Move to trash</button>
      </div>
      <div className="k-col k-gap k-grow">
        <span className="k-line"><button className="btn icon" type="button" aria-label="Fit to screen" aria-describedby="k-tt"><Icon name="fit" /></button><span id="k-tt" role="tooltip" className="tip">Fit to screen <span className="k">0</span></span></span>
        <Alert tone="ok" act={<button type="button" className="btn sm">Undo</button>}>Link copied</Alert>
        <Alert tone="warn" act={<a href="#kit">Run the source</a>}>This picture is 2 days behind Azure.</Alert>
        <Alert tone="bad">The source did not answer.</Alert>
        <Alert>Matches Azure Resource Graph as of 2h ago.</Alert>
      </div>
    </div>
  );
}

function Cards() {
  return (
    <>
      <div className="k-two">
        <article className="doc-card">
          <a className="cover" href="#kit" aria-label="Open Shop Architecture" />
          <div className="thumb">
            <svg viewBox="0 0 240 150" aria-hidden="true">
              <rect x="72" y="22" width="152" height="110" rx="9" fill="var(--panel)" stroke="var(--line2)" />
              <rect x="14" y="63" width="42" height="24" rx="6" fill="var(--slate-fill)" stroke="var(--slate-stroke)" />
              <rect x="88" y="48" width="50" height="22" rx="6" fill="var(--blue-fill)" stroke="var(--blue-stroke)" />
              <rect x="88" y="90" width="50" height="22" rx="6" fill="var(--blue-fill)" stroke="var(--blue-stroke)" />
              <rect x="162" y="48" width="48" height="22" rx="6" fill="var(--emerald-fill)" stroke="var(--emerald-stroke)" />
              <rect x="162" y="90" width="48" height="22" rx="6" fill="var(--amber-fill)" stroke="var(--amber-stroke)" />
              <path d="M56 75H72V59H88M72 75V101H88M138 59H162M138 101H162" fill="none" stroke="var(--ink2)" />
            </svg>
          </div>
          <div className="acts"><button className="btn sm icon" type="button" aria-label="Star Shop Architecture"><Icon name="star" size={14} /></button></div>
          <div className="body"><span className="name">Shop Architecture</span><span className="meta">Your space / 10 views</span><span className="when">2h ago</span></div>
        </article>
        <div className="doc-card" aria-hidden="true">
          <div className="thumb skeleton k-flat" />
          <div className="body"><div className="skeleton k-sk1" /><div className="skeleton k-sk2" /></div>
        </div>
      </div>
      <div className="empty-state">
        <span className="shapes" aria-hidden="true"><i /><i /><i /></span>
        <div><div className="title">Nothing here yet.</div><p>Start with a decision, a standard, or a picture of your system.</p></div>
        <button className="btn primary k-push" type="button">Start a diagram</button>
      </div>
    </>
  );
}

const Bar = ({ label, value, of, tone }: { readonly label: string; readonly value: number; readonly of?: string; readonly tone?: 'ok' }) => (
  <div className="f-row">
    <div className="k-split"><span>{label}</span><span className={`mono ${tone ? 'k-okt' : 'k-muted'}`}>{of ?? value}</span></div>
    <div className={`progress${tone ? ` ${tone}` : ''}`} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i style={{ width: `${value}%` }} /></div>
  </div>
);

function Palette() {
  return (
    <div className="menu k-palette" role="dialog" aria-label="Command palette">
      <label className="k-pal-in"><Icon name="search" size={17} /><span className="sr-only">Command</span><input defaultValue="orders" /><kbd>Esc</kbd></label>
      <div className="k-pal-list">
        <div className="caps group">Boxes</div>
        <a role="menuitem" href="#kit" className="k-hit"><span className="k-dotbox fam-blue" /><span className="k-col"><span className="k-strong"><mark>Orders</mark> API</span><span className="f-hint">Shop Architecture / Application Tier</span></span><span className="k">Enter</span></a>
        <a role="menuitem" href="#kit" className="k-hit"><span className="k-dotbox fam-emerald" /><span className="k-col"><span className="k-strong"><mark>Orders</mark> DB</span><span className="f-hint">Shop Architecture / Data Tier</span></span></a>
        <div className="caps group">Actions</div>
        <a role="menuitem" href="#kit"><Icon name="import" size={15} />Import a drawing<span className="k">Ctrl I</span></a>
        <a role="menuitem" href="#kit"><Icon name="moon" size={15} />Switch to dark theme<span className="k">Shift D</span></a>
      </div>
    </div>
  );
}

const SWATCHES = ['k-c-bg', 'k-c-panel', 'k-c-ink', 'k-c-accent', 'k-c-soft'];

export function KitView() {
  return (
    <main className="k-page" id="kit">
      <div className="k-head">
        <PageHeader
          tile={{ form: 'icon', icon: 'grid' }}
          above={<span className="caps">Vantage interface kit</span>}
          title="The parts every screen is built from"
          bar
        />
        <div className="k-chips" aria-hidden="true">
          <span className="k-mark" dangerouslySetInnerHTML={{ __html: MARK }} />
          {SWATCHES.map((c) => (
            <span key={c} className={c} />
          ))}
        </div>
      </div>
      <div className="k-grid">
        <Panel id="btn" title="Buttons" hint="One primary per surface"><Buttons /></Panel>
        <Panel id="in" title="Fields" hint="Sunken paused, raised on focus"><Fields /></Panel>
        <Panel id="ch" title="Choices" hint="These ones work"><Choices /></Panel>
        <Panel id="st" title="Status and identity" hint="Always a word with the color"><Status /></Panel>
        <Panel id="who" title="People and agents" hint="A face alone did it by hand"><WhoDidIt /></Panel>
        <Panel id="nav" title="Navigation"><Nav /></Panel>
        <Panel id="menu" title="Menus and overlays"><Overlays /></Panel>
        <Panel id="pal" title="Command palette" hint="Ctrl K from anywhere: jump, act, or search inside every diagram" wide><Palette /></Panel>
        <Panel id="card" title="Cards and empty states"><Cards /></Panel>
        <Panel id="prog" title="Progress">
          <Bar label="Rendering 9 views" value={66} of="6 of 9" />
          <Bar label="Layout score" value={96} tone="ok" />
          <div className="k-line k-accent"><span className="spinner" aria-hidden="true" /><span className="f-hint">Rendering; this page refreshes when the picture is ready</span></div>
        </Panel>
      </div>
    </main>
  );
}
