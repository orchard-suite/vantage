/**
 * Records and standards' Rulers tab (VAN-2017): findings, who rules each
 * workspace's records, the tree of layers with the policy each sets and
 * its editor, deputies, proposals waiting, recent policy changes, and the
 * standard's settings.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { AdminGovernanceModel } from '../../../hub/src/web/admin-governance.ts';
import type { DeputyRow } from '../../../hub/src/governance/access.ts';
import { Time } from '../kit/time.tsx';
import { PolicyForm } from '../kit/policy.tsx';
import { AdmSec, GovTable, Named, Pill } from '../kit/admin.tsx';

const SEV_TONE = { high: 'bad', medium: 'warn', low: '' } as const;
const yes = (b: boolean): string => (b ? 'Yes' : 'No');
const Nobody = () => <Pill p={{ text: 'Nobody', tone: 'bad' }} />;

const Deputies = ({ list, none }: { readonly list: readonly DeputyRow[]; readonly none: ReactNode }) => (
  <GovTable head={['Rules for', 'Deputy', 'Until']} rows={list.map((d) => [<Named key="r" who={d.ruler} />, <Named key="d" who={d.deputy} />, d.until])} none={none} />
);

export function ApprovalsPart({ g }: { readonly g: AdminGovernanceModel }) {
  return (
    <div className="adm">
      <p className="adm-sum">{g.sum}</p>
      <AdmSec id="s-find" title="Findings" count={g.findings.length}>
        {g.findings.length ? (
          <ul className="gov-find">
            {g.findings.map((f, i) => (
              <li key={i}>
                <span>
                  <span className={`pill gov-sev ${SEV_TONE[f.severity]}`}>{f.severity}</span>
                </span>
                <span>
                  <a className="link" href={f.href}>
                    <b>{f.title}</b>
                  </a>
                </span>
                <span>{f.detail}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">All good. Every space with decisions has someone to approve them.</p>
        )}
      </AdmSec>
      <AdmSec id="s-ws" title="Who approves each space's decisions" count={g.workspaces.length} note="Who can approve a new decision in each space.">
        <GovTable
          head={['Workspace', 'Rules its records now', 'Needs', 'Writer kept out', 'Agents rule', 'A record that sets a line']}
          rows={g.workspaces.map((w) => [
            <>
              <a className="link" href={`/settings/spaces/${encodeURIComponent(w.slug)}#sp-authority`}>
                <b>{w.name}</b>
              </a>
              <br />
              <span className="pol-from">{w.registries}</span>
            </>,
            w.rulers.length ? w.rulers.join(', ') : <Nobody />,
            w.needs,
            yes(w.separate),
            yes(w.agents),
            w.lines,
          ])}
          none="No space has decisions yet."
        />
      </AdmSec>
      <AdmSec id="s-tree" title="Approval rules by level" note="The closest level with a rule wins. A locked level applies to everything below it.">
        <ul className="gov-tree">
          {g.layers.map((l) => (
            <li key={l.id} id={l.id} style={{ '--d': l.depth } as CSSProperties}>
              <details>
                <summary>
                  <b>{l.name}</b>
                  <span className="pill">{l.kind}</span>
                  {l.lock ? <Pill p={l.lock} /> : null}
                  <span className="gov-sets">{l.sets}</span>
                </summary>
                {l.by ? <span className="pol-from">{l.by}</span> : null}
                {l.held ? <p className="sec-note">{l.held}</p> : null}
                <PolicyForm layer={l.api} own={l.policy} lockable />
              </details>
            </li>
          ))}
        </ul>
      </AdmSec>
      <AdmSec id="deputies" title="Deputies" count={g.deputies.length}>
        <Deputies list={g.deputies} none={<>No deputies yet. People pick theirs in <a href="/settings/preferences#away">Preferences</a>.</>} />
      </AdmSec>
      <AdmSec id="waiting" title="Proposals waiting" count={g.waiting.length} note="Oldest first.">
        <GovTable
          head={['Record', 'Days', 'Waits on', 'Approvals']}
          rows={g.waiting.map((w) => [
            <>
              <a className="link" href={w.url}>
                <b>{w.ref}</b>
              </a>{' '}
              {w.title}
            </>,
            w.days,
            <>
              {w.rulers.length ? w.rulers.join(', ') : <Nobody />}
              {w.escalated ? (
                <>
                  {' '}
                  <Pill p={{ text: 'escalated', tone: 'warn' }} />
                </>
              ) : null}
            </>,
            w.approvals,
          ])}
          none="Nothing is waiting."
        />
      </AdmSec>
      <AdmSec id="s-changes" title="Approval rule changes">
        <GovTable
          head={['When', 'Who', 'What changed', 'Who gained or lost the right to rule']}
          rows={g.changes.map((c) => [<Time key="t" at={c.at}>{c.at.slice(0, 16).replace('T', ' ')} UTC</Time>, <Named key="w" who={c.who} />, c.what, c.shift])}
          none="No approval rule has changed yet."
        />
      </AdmSec>
      <AdmSec id="s-std" title="The standard's settings">
        <dl className="rules">
          {g.standard.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="sec-note">An admin can change these settings.</p>
      </AdmSec>
    </div>
  );
}
