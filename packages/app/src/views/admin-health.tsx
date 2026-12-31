/**
 * The Health room's own parts (VAN-5048 point 4), in their fold: the
 * workers and their lanes with leases lost, the jobs that failed with
 * their last error, the search index against the database with Reindex,
 * and the stores with growth. Apart from them, what the hub was searched
 * for most (VAN-3127), which is no check. How each part stands is its box at the top
 * of the room.
 */
import type { HealthModel } from '../../../hub/src/web/health.ts';
import { CallButton } from '../kit/settings.tsx';

export function HealthParts({ h }: { readonly h: HealthModel }) {
  const failed = h.failed.reduce((s, f) => s + f.n, 0);
  return (
    <>
      <section className="st-sec" id="hl-workers" aria-labelledby="h-workers">
        <div className="st-h">
          <h2 id="h-workers">Workers and lanes</h2>
          <p>Each lane takes its kinds of job with its own slots. A lane scales on how long its oldest due job has waited.</p>
        </div>
        <ul className="hl-rows">
          {h.lanes.map((l) => (
            <li key={l.name} className={l.tone}>
              <b>{l.name}</b>
              <span>
                {l.slots} slots a worker, takes {l.kinds}
              </span>
              <span className="hl-num">
                {l.due} due, {l.wait}
              </span>
            </li>
          ))}
          {h.workers.map((w) => (
            <li key={w.id}>
              <b className="ld-mono">{w.id}</b>
              <span>{w.running === 1 ? '1 job running' : `${w.running} jobs running`}</span>
              <span className="hl-num">since {w.since}</span>
            </li>
          ))}
          {h.lost.map((l) => (
            <li key={l.worker} className="warn">
              <b className="ld-mono">{l.worker}</b>
              <span>lost {l.n === 1 ? '1 lease' : `${l.n} leases`}: it died or hung, and the jobs went back to the queue</span>
              <span className="hl-num">last {l.at}</span>
            </li>
          ))}
        </ul>
        {!h.workers.length ? <p className="st-note hl-pad">No worker holds a job right now.</p> : null}
      </section>

      <section className="st-sec" id="hl-failed" aria-labelledby="h-failed">
        <div className="st-h">
          <h2 id="h-failed">Failed jobs</h2>
          <span className="n">{failed || ''}</span>
          <p>Jobs that ran out of attempts in this window, by kind, with the newest error.{h.retrying ? ` ${h.retrying} more failed once and will try again.` : ''}</p>
        </div>
        {h.failed.length ? (
          <ul className="hl-rows">
            {h.failed.map((f) => (
              <li key={f.kind} className="bad">
                <b>{f.kind}</b>
                <span className="hl-said">{f.error}</span>
                <span className="hl-num">
                  {f.n === 1 ? 'once' : `${f.n} times`}, last {f.at}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="st-note hl-pad">No job failed in this window.</p>
        )}
      </section>

      <section className="st-sec" id="hl-index" aria-labelledby="h-index">
        <div className="st-h">
          <h2 id="h-index">Search index</h2>
          <span className="sp" />
          {h.index ? <CallButton label="Reindex" method="POST" url="/api/v1/admin/index/reconcile" confirm="Count the index against the database now, and push what is missing or gone?" /> : null}
        </div>
        {h.index ? (
          <>
            <ul className="hl-rows">
              {h.index.rows.map((r) => (
                <li key={r.collection} className={r.tone}>
                  <b>{r.collection}</b>
                  <span>
                    {r.vantage.toLocaleString('en-US')} in Vantage, {r.held.toLocaleString('en-US')} in the index
                  </span>
                  <span className="hl-num">{r.says}</span>
                </li>
              ))}
            </ul>
            <p className="st-note hl-pad">
              {h.index.feed}. {h.index.last}
            </p>
          </>
        ) : (
          <p className="st-note hl-pad">This hub keeps no search index.</p>
        )}
      </section>

      <section className="st-sec" id="hl-stores" aria-labelledby="h-stores">
        <div className="st-h">
          <h2 id="h-stores">Stores</h2>
          {h.stores ? <p>As the census counted them on {h.stores.day}.</p> : null}
        </div>
        {h.stores ? (
          <ul className="hl-rows">
            <li>
              <b>Database</b>
              <span>{h.stores.database.size}</span>
              <span className="hl-num">{h.stores.database.growth}</span>
            </li>
            <li className={h.stores.files?.tone}>
              <b>File store</b>
              <span>{h.stores.files ? `${h.stores.files.used} used of ${h.stores.files.size} (${h.stores.files.share}%)` : 'Not a disk the hub can measure'}</span>
              <span className="hl-num">{h.stores.named}</span>
            </li>
          </ul>
        ) : (
          <p className="st-note hl-pad">The census has not counted the stores yet. Count now, above, to see them.</p>
        )}
      </section>
    </>
  );
}

/** What the whole hub was searched for most in the window, under a heading of the room's own. */
export function TopSearches({ s }: { readonly s: HealthModel['searches'] }) {
  if (!s) return <p className="ld-none">Platform admins and org readers see what the hub was searched for.</p>;
  if (!s.rows.length) return <p className="ld-none">Nobody searched in this window.</p>;
  return (
    <section className="runs-box" id="hl-searches" aria-label="Top searches">
      <table className="run-items an-table an-words">
        <thead>
          <tr>
            <th>Words</th>
            <th className="n">Times</th>
            <th className="n">Found nothing</th>
            <th className="n hide-s">Days</th>
            <th className="n">Last</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={`${r.pattern ? 'p' : 'w'}:${r.words}`}>
              <td>{r.pattern ? <code>{r.words}</code> : r.words}</td>
              <td className="n">{r.times}</td>
              <td className="n">{r.missed}</td>
              <td className="n hide-s">{r.days}</td>
              <td className="n">{r.last}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
