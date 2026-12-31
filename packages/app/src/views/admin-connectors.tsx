/**
 * The Connectors and drift room (VAN-5048 point 4). Every connector is one
 * square, colored by its last read and grouped by kind; the one it opens
 * shows how long it has failed, what that stopped, its recent reads, and
 * Read now and Stop. Drift lists the documents whose boxes disagree with
 * what was read, beside the hub's links to the catalog; publications sit on
 * a tab of their own with their last send.
 */
import { Alert } from '../kit/alert.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ConnectorsModel, OpenConnector, ReadLine } from '../../../hub/src/web/connectors-room.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AdmSec, AdminAct, Flow, Pill } from '../kit/admin.tsx';

const at = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Read({ r, open }: { readonly r: ReadLine; readonly open: boolean }) {
  return (
    <li>
      <details id={`read-${r.id}`} className={`cn-read ${r.ok ? 'ok' : 'bad'}`} open={open}>
        <summary>
          <span className="cn-dot" aria-hidden="true" />
          <span>{r.line}</span>
          <Time at={r.at}>{at(r.at)}</Time>
        </summary>
        {r.error ? (
          <Alert tone="bad" closable={false} more={<pre className="cn-log">{r.error}</pre>}>
            {r.error.split('\n')[0]}
          </Alert>
        ) : null}
        {r.warnings.length ? (
          <Alert
            tone="warn"
            closable={false}
            more={
              <ul>
                {r.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            }
          >
            {r.warnings.length === 1 ? r.warnings[0] : `${r.warnings.length} warnings`}
          </Alert>
        ) : null}
        {!r.error && !r.warnings.length ? <p className="cn-none">Nothing went wrong.</p> : null}
      </details>
    </li>
  );
}

function Opened({ o }: { readonly o: OpenConnector }) {
  return (
    <section className={`cn-open${o.failing ? ' bad' : ''}`} aria-label={`Open: ${o.flow.name}`}>
      <ul className="flows">
        <Flow f={o.flow} />
      </ul>
      {o.failing ? <p className="cn-failing">{o.failing}</p> : null}
      <div className="cn-acts">
        {o.failedRead ? (
          <a className="btn sm" href={`#read-${o.failedRead}`}>
            Open what failed
          </a>
        ) : null}
        {o.readNow ? <AdminAct label="Read now" method="POST" url={o.readNow} tone="primary" /> : null}
        {o.stop ? <AdminAct label="Stop" method="POST" url={o.stop} tone="danger" confirm={`Stop ${o.flow.name}? It reads nothing until an admin approves it again.`} /> : null}
      </div>
      <h3 className="cn-h">Recent reads</h3>
      {o.reads.length ? (
        <ul className="cn-reads">
          {o.reads.map((r) => (
            <Read key={r.id} r={r} open={r.id === o.failedRead} />
          ))}
        </ul>
      ) : (
        <p className="none-line">It has not read yet.</p>
      )}
    </section>
  );
}

function Connectors({ m }: { readonly m: NonNullable<ConnectorsModel['connectors']> }) {
  return (
    <>
      <AdmSec title="Every connector" about="One square each, colored by its last read. Open one to see its reads.">
        {m.groups.length ? (
          <div className="cn-wall">
            {m.groups.map((g) => (
              <div key={g.kind} className="cn-group">
                <span className="cn-kind">
                  {g.label} <span className="tally">{g.squares.length}</span>
                </span>
                <div className="cn-squares">
                  {g.squares.map((s) => (
                    <a key={s.id} className={`cn-sq ${s.tone}`} href={s.href} title={s.title} aria-label={s.title} aria-current={s.current ? 'true' : undefined} />
                  ))}
                </div>
              </div>
            ))}
            <p className="cn-key">
              {m.key.map((k) => (
                <span key={k.tone}>
                  <i className={`cn-sq ${k.tone}`} aria-hidden="true" />
                  {k.label} {k.n}
                </span>
              ))}
            </p>
          </div>
        ) : (
          <p className="none-line">No connector reads into this hub yet.</p>
        )}
      </AdmSec>
      {m.open ? <Opened o={m.open} /> : null}
      {m.waiting.length ? (
        <AdmSec title="Waits for your approval" count={m.waiting.length} note="A new or changed connector reads nothing until an admin approves it.">
          <ul className="flows">
            {m.waiting.map((f) => (
              <Flow key={f.id} f={f} />
            ))}
          </ul>
        </AdmSec>
      ) : null}
    </>
  );
}

function Drift({ m }: { readonly m: NonNullable<ConnectorsModel['drift']> }) {
  return (
    <>
      <AdmSec title="Documents that disagree with what was read" count={m.docs.length} note="Across every space. Open one to see each box that drifted.">
        {m.docs.length ? (
          <ul className="cn-drift">
            {m.docs.map((d) => (
              <li key={d.href}>
                <a className="link" href={d.href}>
                  {d.name}
                </a>
                <small>{d.workspace}</small>
                <span>{d.line}</span>
                <Time at={d.at}>{at(d.at)}</Time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">Every bound document matches what was read.</p>
        )}
      </AdmSec>
      <AdmSec title="Links to the catalog" note="What the hub sends to the catalog and reads back from it.">
        <dl className="cn-cat">
          {m.catalog.map((k) => (
            <div key={k.name} className={k.tone}>
              <dt>{k.name}</dt>
              <dd>{k.text}</dd>
            </div>
          ))}
        </dl>
      </AdmSec>
    </>
  );
}

export function AdminConnectors({ view: m }: { readonly view: ViewOf<'admin-connectors'> }) {
  return (
    <div className="adm cn">
      <PageHeader tile={{ form: 'icon', icon: 'updown' }} title="Connectors and drift" sub={[m.sum]} actions={<ViewTabs label="Connectors and drift" tabs={m.tabs} />} />
      {m.connectors ? <Connectors m={m.connectors} /> : null}
      {m.drift ? <Drift m={m.drift} /> : null}
      {m.publications ? (
        <AdmSec title="Publications" count={m.publications.lines.length} note={m.publications.note} extra={m.publications.waiting ? <Pill p={{ text: m.publications.waiting, tone: 'warn' }} /> : undefined}>
          {m.publications.lines.length ? (
            <ul className="flows">
              {m.publications.lines.map((f) => (
                <Flow key={f.id} f={f} />
              ))}
            </ul>
          ) : (
            <p className="none-line">Nothing sends out of this hub yet.</p>
          )}
        </AdmSec>
      ) : null}
    </div>
  );
}
