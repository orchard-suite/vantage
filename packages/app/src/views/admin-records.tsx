/**
 * The Records and standards room (VAN-5048 point 7): who rules each
 * registry and the proposals waiting; the open findings, each assigned or
 * dismissed with a note from its row; each scope's standard editions and
 * exceptions; and every kind of work beside what it builds on.
 */
import { usePhone } from '../frame/page-bar.ts';
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FindingRow, RecordsRoomModel } from '../../../hub/src/web/records-room.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AdmSec, GovTable, Named, Pill } from '../kit/admin.tsx';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';
import { ApprovalsPart } from './admin-govern.tsx';
import { PersonField } from './item-assign.tsx';

const SEV_TONE: Readonly<Record<string, 'bad' | 'warn' | ''>> = { high: 'bad', medium: 'warn' };
const field = (e: FormEvent<HTMLFormElement>, name: string): string => String(new FormData(e.currentTarget).get(name) ?? '').trim();

/** One finding: what it says, its owner, and the form its owner or an assigner opens. */
function Finding({ f, assign }: { readonly f: FindingRow; readonly assign: string }) {
  const w = useWrite();
  const [open, setOpen] = useState<'assign' | 'dismiss' | null>(null);
  const done = (ok: boolean): void => void (ok && setOpen(null));
  const owner = (who: string): void => void w.run('PUT', assign, { item: f.key, owner: who }).then(done);
  const onAssign = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    owner(field(e, 'person'));
  };
  const onDismiss = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void w.run('POST', f.move, { to: 'dismissed', note: field(e, 'note') }).then(done);
  };
  return (
    <li className="rr-find">
      <span>
        <Pill p={{ text: f.severity, tone: SEV_TONE[f.severity] ?? '' }} />
      </span>
      <span className="rr-what">
        <a className="link" href={f.href}>
          <b>{f.title}</b>
        </a>
        <span className="rr-meta">
          {f.key} · {f.detector} · {f.space} · raised {f.raised}, {f.days === 1 ? '1 day' : `${f.days} days`} ago
        </span>
      </span>
      <span className="rr-owner">{f.owner ? <Named who={f.owner} /> : <Pill p={{ text: 'Nobody owns it', tone: 'warn' }} />}</span>
      <span className="rr-acts">
        <button type="button" className="btn sm" aria-expanded={open === 'assign'} onClick={() => setOpen(open === 'assign' ? null : 'assign')}>
          Assign
        </button>
        {f.mine ? (
          <button type="button" className="btn sm ghost" aria-expanded={open === 'dismiss'} onClick={() => setOpen(open === 'dismiss' ? null : 'dismiss')}>
            Dismiss
          </button>
        ) : null}
      </span>
      {open === 'assign' ? (
        <form className="rr-form" onSubmit={onAssign} aria-label={`Assign ${f.key}`}>
          <PersonField label="Who owns it" />
          <button className="btn sm primary" disabled={w.busy}>
            Make owner
          </button>
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => owner('me')}>
            Me
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(null)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
      {open === 'dismiss' ? (
        <form className="rr-form" onSubmit={onDismiss} aria-label={`Dismiss ${f.key}`}>
          <input className="field" name="note" aria-label="Why nothing is done" placeholder="Why nothing is done about it" required autoFocus />
          <button className="btn sm primary" disabled={w.busy}>
            Dismiss
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(null)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </li>
  );
}

function FindingsPart({ m }: { readonly m: NonNullable<RecordsRoomModel['findings']> }) {
  return (
    <div className="adm">
      <p className="adm-sum">{m.sum}</p>
      <AdmSec id="s-insights" title="Open findings" count={m.rows.length + m.more} note="The most severe first, then the oldest. Assign one to a person, or, as its owner, dismiss it with why.">
        {m.rows.length ? (
          <ul className="rr-finds">
            {m.rows.map((f) => (
              <Finding key={f.key} f={f} assign={m.assign} />
            ))}
          </ul>
        ) : (
          <p className="none-line">No open findings.</p>
        )}
        {m.more ? <p className="sec-note">{m.more} more past these.</p> : null}
      </AdmSec>
    </div>
  );
}

function StandardsPart({ m }: { readonly m: NonNullable<RecordsRoomModel['standards']> }) {
  return (
    <div className="adm">
      <AdmSec id="s-editions" title="Editions" count={m.editions.length} note="Each area's published edition, the next one waiting, and its exceptions.">
        <GovTable
          head={['Area', 'Published', 'Next', 'Exceptions']}
          rows={m.editions.map((e) => [
            <a key="s" className="link" href={e.href}>
              <b>{e.scope}</b>
            </a>,
            e.published,
            e.next ? (
              <>
                {e.next}
                {e.problems.length ? (
                  <ul className="rr-problems">
                    {e.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              'Nothing waits'
            ),
            e.exceptions,
          ])}
          none="No area has a standard yet."
        />
      </AdmSec>
      <AdmSec id="s-exceptions" title="Exceptions" count={m.exceptions.length} note="Asked ones first, then those in force.">
        <GovTable
          head={['#', 'Area', 'Line', 'Why', 'State', 'Ends', 'Who']}
          rows={m.exceptions.map((x) => [String(x.number), x.scope, x.line, x.reason, <Pill key="p" p={{ text: x.state, tone: x.tone }} />, x.ends || 'No end', x.by])}
          none="No exceptions."
        />
      </AdmSec>
    </div>
  );
}

function KindsPart({ m }: { readonly m: NonNullable<RecordsRoomModel['kinds']> }) {
  return (
    <div className="adm">
      <p className="adm-sum">{m.sum}</p>
      {m.groups.map((g) => (
        <AdmSec key={g.base} title={`Built on ${g.base}`} count={g.kinds.length} note={g.line}>
          <GovTable
            head={['Kind', 'Workspace', 'Stages', 'Moved', 'Against its base']}
            rows={g.kinds.map((k) => [
              <a key="k" className="link" href={k.href}>
                <b>{k.name}</b>
              </a>,
              k.space,
              k.stages,
              k.moved ? `${k.moved} change${k.moved === 1 ? '' : 's'}` : 'None',
              <span key="d" className={k.same ? 'rr-same' : 'rr-differs'}>{k.differs}</span>,
            ])}
            none="No kinds."
          />
        </AdmSec>
      ))}
      {m.groups.length ? null : <p className="none-line">No space keeps tracked work yet.</p>}
    </div>
  );
}

export function AdminRecords({ view: v }: { readonly view: ViewOf<'admin-records'> }) {
  return (
    <div className="adm rr">
      <PageHeader tile={{ form: 'icon', icon: 'book' }} title="Records and standards" sub={[v.narrowed, usePhone() ? (v.rulers ?? v.findings ?? v.kinds)?.sum : undefined]} actions={<ViewTabs label="Records and standards" tabs={v.tabs} />} />
      {v.rulers ? <ApprovalsPart g={v.rulers} /> : null}
      {v.findings ? <FindingsPart m={v.findings} /> : null}
      {v.standards ? <StandardsPart m={v.standards} /> : null}
      {v.kinds ? <KindsPart m={v.kinds} /> : null}
    </div>
  );
}
