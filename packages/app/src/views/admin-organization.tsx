/**
 * The Organization room (VAN-5048 points 4 and 7): the scope tree beside
 * the scope it opens, with who may open each of its spaces as a grid, its
 * jobs and spend, and what needs a look there. Its tabs hold who sets the
 * rules, moving things with a preview and Undo, approvals, and access.
 */
import { useState, type CSSProperties, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { OrgCore, OrgMove, OrgNode } from '../../../hub/src/web/organization.ts';
import type { ReorganizeReport } from '../../../hub/src/identity/reorganize.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AdmSec, ViewAs } from '../kit/admin.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { RulesPart } from './governance.tsx';
import { AccessPart, ApprovalsPart } from './admin-govern.tsx';

const ROLE = { author: 'A', viewer: 'V', '': '·' } as const;
const ROLE_WORD = { author: 'Author', viewer: 'Viewer', '': 'No access' } as const;

function Tree({ m }: { readonly m: OrgCore }) {
  return (
    <aside className="org-tree" aria-label="The org chart">
      <nav className="org-filters" aria-label="Show">
        {m.filters.map((f) => (
          <a key={f.id} className="chip" href={f.href} {...(f.on ? { 'aria-current': 'page' as const } : {})}>
            {f.label}
            {f.n !== undefined ? <span className="tally">{f.n}</span> : null}
          </a>
        ))}
      </nav>
      <div className="org-th" aria-hidden="true">
        <span>Area</span>
        <span>Spaces</span>
        <span>Spend</span>
      </div>
      {m.tree.length ? (
        <ul className="org-rows">
          {m.tree.map((r) => (
            <li key={r.id} style={{ '--d': r.depth } as CSSProperties}>
              <a href={r.href} {...(r.current ? { 'aria-current': 'page' as const } : {})}>
                <span className="org-name">
                  <b>{r.name}</b>
                  <small>
                    {r.kind}
                    {r.steward ? ` · ${r.steward}` : ' · no steward'}
                  </small>
                </span>
                <span className="org-n">{r.spaces}</span>
                <span className="org-n">{r.spend}</span>
                <i className={`org-dot ${r.tone}`} role="img" aria-label={r.tone === 'warn' ? 'Needs a look' : r.tone === 'idle' ? 'No space' : 'Healthy'} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="none-line">{m.treeNone}</p>
      )}
    </aside>
  );
}

function Grid({ g }: { readonly g: OrgNode['grid'] }) {
  if (!g.spaces.length) return <p className="none-line">No space here yet, so nobody has access to show.</p>;
  if (!g.rows.length) return <p className="none-line">Each space here is open to its owner alone.</p>;
  return (
    <div className="org-grid-at">
      <table className="org-grid">
        <thead>
          <tr>
            <th scope="col">Who</th>
            {g.spaces.map((s) => (
              <th key={s.slug} scope="col">
                <a className="link" href={`/settings/spaces/${encodeURIComponent(s.slug)}#sp-members`}>
                  {s.name}
                </a>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {g.rows.map((r) => (
            <tr key={`${r.what}:${r.who}`}>
              <th scope="row">
                <span className="org-who">
                  <b>{r.who}</b>
                  <small>{r.what}</small>
                </span>
                {r.viewAs ? <ViewAs id={r.viewAs.id} name={r.viewAs.name} /> : null}
              </th>
              {r.roles.map((x, i) => (
                <td key={i} className={`org-r ${x || 'none'}`} title={`${ROLE_WORD[x]} in ${g.spaces[i]?.name ?? ''}`}>
                  {ROLE[x]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {g.more ? <p className="sec-note">And {g.more}.</p> : null}
    </div>
  );
}

function Node({ n }: { readonly n: OrgNode }) {
  return (
    <div className="org-node">
      {n.crumbs.length ? (
        <nav className="org-crumbs" aria-label="Above it">
          {n.crumbs.map((c) =>
            c.href ? (
              <a key={c.name} className="link" href={c.href}>
                {c.name}
              </a>
            ) : (
              <span key={c.name}>{c.name}</span>
            ),
          )}
        </nav>
      ) : null}
      <h2>{n.name}</h2>
      <p className="org-meta">
        <span className="pill">{n.kind}</span>
        <span>{n.steward}</span>
        <span>{n.counts}</span>
        {n.looks ? <span className="pill warn">{n.looks} to look at</span> : null}
        {n.home ? (
          <a className="link" href={n.home.href}>
            Its front page
          </a>
        ) : null}
      </p>
      <p className="org-say">{n.say}</p>
      <AdmSec title="Who may open its spaces" note="A for author, V for viewer. View as shows the hub as that person sees it.">
        <Grid g={n.grid} />
      </AdmSec>
      <div className="org-two">
        <AdmSec title="Jobs and spend" count={n.spend.total} note="This month, by job and by space.">
          {n.spend.lines.length ? (
            <ul className="org-spend">
              {n.spend.lines.map((l) => (
                <li key={l.name}>
                  <span>
                    <b>{l.name}</b>
                    <small>{l.line}</small>
                  </span>
                  <span className="org-bar" aria-hidden="true">
                    <i style={{ width: `${l.pct}%` }} />
                  </span>
                  <span className="org-n">{l.amount}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="none-line">No job or agent spent here this month.</p>
          )}
        </AdmSec>
        <AdmSec title="Needs a look here" count={n.findings.length}>
          {n.findings.length ? (
            <ul className="org-looks">
              {n.findings.map((f, i) => (
                <li key={i} className={f.tone}>
                  <a className="link" href={f.href}>
                    <b>{f.title}</b>
                  </a>
                  <small>{f.detail}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="none-line">All good here.</p>
          )}
        </AdmSec>
      </div>
    </div>
  );
}

/** A move's report in words: each move, each source it rewrites, and what it cannot reach. */
function Report({ r }: { readonly r: ReorganizeReport }) {
  return (
    <div className="org-report" aria-live="polite">
      <p>
        <b>{r.dryRun ? `This would move ${r.moves.length === 1 ? '1 thing' : `${r.moves.length} things`}. Nothing has changed yet.` : `Moved ${r.moves.length === 1 ? '1 thing' : `${r.moves.length} things`}.`}</b>
      </p>
      <ul>
        {r.moves.map((m) => (
          <li key={m.id}>
            {m.from} to{' '}
            <a className="link" href={m.url}>
              {m.to}
            </a>
          </li>
        ))}
      </ul>
      <p>{r.rewritten.length ? `${r.dryRun ? 'It would rewrite the links in' : 'It rewrote the links in'} ${r.rewritten.map((x) => x.title || x.source).join(', ')}.` : 'No other page or record links to it.'}</p>
      {r.cannot.length ? <p>{`You cannot write ${r.cannot.map((x) => x.title || x.source).join(', ')}, so ${r.cannot.length === 1 ? 'it keeps' : 'they keep'} the old address, which still opens it.`}</p> : null}
      {r.hidden ? <p>{`${r.hidden} more ${r.hidden === 1 ? 'place links' : 'places link'} to it where you cannot open; the old address keeps ${r.hidden === 1 ? 'it' : 'them'} working.`}</p> : null}
    </div>
  );
}

function MovePart({ m }: { readonly m: OrgMove }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [plan, setPlan] = useState<Record<string, unknown> | null>(null);
  const [report, setReport] = useState<ReorganizeReport | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [undone, setUndone] = useState<ReorganizeReport | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '').trim();
    const step = { thing: text('thing'), ...(text('workspace') ? { workspace: text('workspace') } : {}), ...(text('slug') ? { slug: text('slug') } : {}), ...(text('registry') ? { registry: text('registry').toUpperCase() } : {}) };
    const body = { steps: [step], ...(text('message') ? { message: text('message') } : {}) };
    setPlan(body);
    void w.run<ReorganizeReport>('POST', '/api/v1/reorganizations', { ...body, dryRun: true }, (r) => setReport(r));
  };
  const apply = (): void => {
    if (plan) void w.run<ReorganizeReport>('POST', '/api/v1/reorganizations', plan, async (r) => {
      setReport(r);
      setPlan(null);
      await refresh();
    });
  };
  const undo = (id: string): void => {
    const dry = armed !== id;
    void w.run<ReorganizeReport>('POST', `/api/v1/reorganizations/${encodeURIComponent(id)}/undo`, { dryRun: dry }, async (r) => {
      setUndone(r);
      setArmed(dry ? id : null);
      if (!dry) await refresh();
    });
  };
  return (
    <div className="org-move">
      <AdmSec title="Move a thing" note="Move a document to another space, or a record to another registry. Every link to it is rewritten, its old address keeps opening it, and Undo puts it back.">
        <form className="pol-form" onSubmit={submit}>
          <label className="pol-f pol-wide">
            What to move
            <input className="field" name="thing" required placeholder="beacon/checkout-flow, or SHOP-2001" />
          </label>
          <label className="pol-f">
            To space
            <select className="field" name="workspace" defaultValue="">
              <option value="">Where it is</option>
              {m.spaces.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="pol-f">
            New name in the address
            <input className="field" name="slug" placeholder="the same when empty" />
          </label>
          <label className="pol-f">
            To registry, for a record
            <input className="field" name="registry" placeholder="SHOP" pattern="[A-Za-z][A-Za-z0-9]{1,9}" />
          </label>
          <label className="pol-f pol-wide">
            Why, for the history
            <input className="field" name="message" maxLength={500} placeholder="Payments took over checkout" />
          </label>
          <div className="pol-acts">
            <button className="btn sm" disabled={w.busy}>
              Preview
            </button>
            {plan && report?.dryRun ? (
              <button type="button" className="btn sm primary" disabled={w.busy || !report.moves.length} onClick={apply}>
                Move it
              </button>
            ) : null}
          </div>
        </form>
        {w.error ? <p className="pol-out">{w.error}</p> : null}
        {report ? <Report r={report} /> : null}
      </AdmSec>
      <AdmSec title="Recent moves" count={m.recent.length} note="Undo shows what it would put back first; press it again to do it.">
        {m.recent.length ? (
          <ul className="org-moved">
            {m.recent.map((x) => (
              <li key={x.id}>
                <span>
                  <b>{x.message}</b>
                  <small>
                    {x.moves} by {x.by}, <Time at={x.at}>{new Date(x.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</Time>
                  </small>
                </span>
                {x.undone ? (
                  <span className="pill">undone</span>
                ) : (
                  <button type="button" className="btn sm" disabled={w.busy} onClick={() => undo(x.id)}>
                    {armed === x.id ? 'Undo it' : 'Undo'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">Nothing has moved yet.</p>
        )}
        {undone ? <Report r={undone} /> : null}
      </AdmSec>
    </div>
  );
}

export function AdminOrganization({ view: v }: { readonly view: ViewOf<'admin-organization'> }) {
  const m = v.org;
  return (
    <div className="adm org">
      <PageHeader tile={{ form: 'icon', icon: 'org' }} title="Organization" sub={['The org chart, who may open each space, what it spends, and who sets the rules.', ...(m.narrowed ? [m.narrowed] : [])]} />
      <ViewTabs label="Organization" tabs={m.tabs} />
      {m.tab === 'scope' ? (
        <div className="org-split">
          <Tree m={m} />
          {m.node ? <Node n={m.node} /> : <p className="none-line">{m.treeNone}</p>}
        </div>
      ) : null}
      {v.rules ? <RulesPart m={v.rules} /> : null}
      {v.move ? <MovePart m={v.move} /> : null}
      {v.approvals ? <ApprovalsPart g={v.approvals} /> : null}
      {v.access ? <AccessPart m={v.access} /> : null}
    </div>
  );
}
