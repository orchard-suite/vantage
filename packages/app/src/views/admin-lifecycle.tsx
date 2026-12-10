/**
 * The Data lifecycle room (VAN-5048 point 4): how long the hub keeps each
 * kind of data and what lets it go; the archived and deleted workspaces,
 * each with its size, its purge date, and Restore; the cleanup and the
 * purge, each saying what it would free before its button; and every
 * restore from a backup.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SpaceRow, Sweep } from '../../../hub/src/web/lifecycle-room.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { AdmSec, AdminAct } from '../kit/admin.tsx';

const day = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

function Space({ r }: { readonly r: SpaceRow }) {
  return (
    <li className={`lc-space${r.tone ? ` ${r.tone}` : ''}`}>
      <div className="lc-who">
        <a href={r.href}>
          <b>{r.name}</b>
        </a>
        <small>
          {r.state === 'archived' ? 'Archived' : 'Deleted'} <Time at={r.since}>{day(r.since)}</Time>
        </small>
      </div>
      <div className="lc-size">
        <b>{r.size}</b>
        <small>{r.holds}</small>
      </div>
      <div className="lc-purge">
        <small>Purge date</small>
        <span>{r.purge}</span>
      </div>
      <div className="lc-acts">
        {r.acts.map((a) => (
          <AdminAct key={a.label} label={a.label} method="POST" url={a.url} {...(a.tone ? { tone: a.tone } : {})} {...(a.confirm ? { confirm: a.confirm } : {})} />
        ))}
      </div>
    </li>
  );
}

function SweepCard({ s, url }: { readonly s: Sweep; readonly url: string }) {
  return (
    <section className="lc-sweep" aria-label={s.title}>
      <h3>{s.title}</h3>
      <small>{s.when} If it went now, it would free:</small>
      <ul>
        {s.frees.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <div className="lc-acts">
        <AdminAct label={s.label} method="POST" url={url} body={s.body} tone={s.id === 'purge' ? 'danger' : 'primary'} confirm={s.confirm} />
      </div>
    </section>
  );
}

export function AdminData({ view: m }: { readonly view: ViewOf<'admin-data'> }) {
  return (
    <div className="adm lc">
      <PageHeader tile={{ form: 'icon', icon: 'layers' }} title="Data lifecycle" sub={[m.sum]} />
      <AdmSec title="What the hub keeps, and for how long" note="Each kind of data, how long it stays, and what lets it go.">
        <dl className="lc-keeps">
          {m.keeps.map((k) => (
            <div key={k.what}>
              <dt>{k.href ? <a href={k.href}>{k.what}</a> : k.what}</dt>
              <dd>{k.keep}</dd>
              <dd className="lc-by">{k.by}</dd>
            </div>
          ))}
        </dl>
      </AdmSec>
      <AdmSec title="Archived and deleted workspaces" count={m.spaces.rows.length} note={m.spaces.rows.length ? `Largest first, ${m.spaces.total} in all. Restore brings one back as it was; Delete starts its purge date.` : undefined}>
        {m.spaces.rows.length ? (
          <ul className="lc-spaces">
            {m.spaces.rows.map((r) => (
              <Space key={r.slug} r={r} />
            ))}
          </ul>
        ) : (
          <p className="none-line">No workspace is archived or deleted.</p>
        )}
      </AdmSec>
      <AdmSec title="Free space now" note="Both go each night on their own. Each says what it would free before you press it.">
        <div className="lc-sweeps">
          {m.sweeps.map((s) => (
            <SweepCard key={s.id} s={s} url={m.url} />
          ))}
        </div>
      </AdmSec>
      <AdmSec title="Restores from a backup" count={m.restores.length} note="Each time this hub was loaded from a backup, and whether the database held the same rows after.">
        {m.restores.length ? (
          <ul className="lc-restores">
            {m.restores.map((r) => (
              <li key={r.id} className={r.ok ? 'ok' : 'bad'}>
                <div className="lc-who">
                  <b>{r.source}</b>
                  <Time at={r.at}>{new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</Time>
                </div>
                <span>{r.line}</span>
                {r.mismatches.length ? (
                  <ul className="lc-miss">
                    {r.mismatches.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">This hub has never been loaded from a backup.</p>
        )}
      </AdmSec>
    </div>
  );
}
