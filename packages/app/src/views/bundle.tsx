/**
 * A bundle's page (VAN-3049): what it holds, who reads it, and the reader's
 * acts by where they stand. A steward also sees who asked and its public
 * sites, with what is held off them (VAN-3089).
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { STANDING_WORDS } from '../../../hub/src/bundles/cards.ts';
import { opens, type BundleAct, type BundleSite } from '../../../hub/src/bundles/view.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { Icon } from '../kit/icon.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';

type Model = ViewOf<'bundle'>;

/** Sends one act to the bundle and reads the page again; a refusal shows under the page. */
function useAct(slug: string): { readonly busy: boolean; readonly error: string | null; readonly run: (a: BundleAct) => void } {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (a: BundleAct): void => {
    setBusy(true);
    setError(null);
    send('POST', `/api/v1/bundles/${encodeURIComponent(slug)}`, a)
      .then(refresh)
      .catch((x: Error) => setError(x.message || 'That did not work; try again.'))
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
}

function Act({ label, primary, busy, onClick }: { readonly label: string; readonly primary?: boolean; readonly busy: boolean; readonly onClick: () => void }) {
  return (
    <button type="button" className={`btn sm${primary ? ' primary' : ''}`} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
}

function List({ xs }: { readonly xs: readonly string[] }) {
  return xs.length ? (
    <ul>
      {xs.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  ) : (
    <p>No one yet.</p>
  );
}

function Sites({ m, busy, run }: { readonly m: Model; readonly busy: boolean; readonly run: (a: BundleAct) => void }) {
  if (!m.sites.length) return null;
  const dark = (s: BundleSite): void => {
    if (confirm('Take the site down? One page will say it is down until you light it again.')) run({ act: 'dark', site: s.id });
  };
  const pull = (): void => {
    const a = prompt('What to take off: a workspace, a document, or a page (shop, shop/guide, shop/guide/pages/x.md)');
    if (a?.trim()) run({ act: 'pull', address: a.trim() });
  };
  return (
    <section aria-labelledby="bd-s">
      <h2 id="bd-s">Public site</h2>
      <ul className="bd-sites">
        {m.sites.map((s) => (
          <li key={s.id} className="bd-site">
            <div className="bd-site-h">
              <a href={s.url} rel="noopener">
                {s.url || s.name}
              </a>
              <span className="pill">{s.dark ? 'Dark' : s.sends.length ? 'Live' : 'Never sent'}</span>
              <span className="bd-site-acts">{s.dark ? <Act label="Light it again" busy={busy} onClick={() => run({ act: 'back', site: s.id })} /> : <Act label="Take it down" busy={busy} onClick={() => dark(s)} />}</span>
            </div>
            {s.failed ? <p className="bd-for">The last send failed: {s.failed}</p> : null}
            {s.sends.length ? (
              <ul className="bd-sends">
                {s.sends.map((x) => (
                  <li key={x.id}>
                    <span>
                      {x.day}, {x.act}
                      {x.documents !== undefined ? `, ${plural(x.documents, 'document')}` : ''}
                    </span>
                    {x.back ? <Act label="Go back to this" busy={busy} onClick={() => run({ act: 'back', site: s.id, manifest: x.id })} /> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      <h3>Held off the site</h3>
      {m.holds.length ? (
        <ul className="bd-sends">
          {m.holds.map((h) => (
            <li key={h}>
              <span>{h}</span>
              <Act label="Release" busy={busy} onClick={() => run({ act: 'release', address: h })} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="bd-for">Nothing is held off.</p>
      )}
      <p>
        <Act label="Pull something off" busy={busy} onClick={pull} />
      </p>
      <p className="bd-for">A pull takes a workspace, a document, or a page off at once, and keeps it off until you release it.</p>
    </section>
  );
}

export function BundleView({ view: m }: { readonly view: Model }) {
  const { busy, error, run } = useAct(m.slug);
  const open = opens(m.standing);
  const archive = `/api/v1/bundles/${encodeURIComponent(m.slug)}/archive`;
  const acts =
    m.standing === 'outside' ? (
      <Act label="Ask to read it" primary busy={busy} onClick={() => run({ act: 'ask', note: prompt('A note for the stewards (optional)') ?? '' })} />
    ) : m.standing === 'asked' ? (
      <span className="pill">Asked; the stewards decide</span>
    ) : (
      <>
        <a className="btn sm" href={archive} download data-full>
          <Icon name="export" size={14} />
          Download
        </a>
        {m.standing === 'reader' ? <Act label="Join" primary busy={busy} onClick={() => run({ act: 'join' })} /> : null}
        {m.following ? <Act label={m.standing === 'joined' ? 'Leave' : 'Stop following'} busy={busy} onClick={() => run({ act: 'leave' })} /> : <Act label="Follow changes" busy={busy} onClick={() => run({ act: 'follow' })} />}
      </>
    );
  return (
    <div className="bundlepage">
      <PageHeader tile={{ form: 'icon', icon: 'layers' }} title={m.name} sub={[STANDING_WORDS[m.standing], open ? plural(m.documents.length, 'document') : '']} actions={acts} />
      <div className="bd-body">
        <div className="bd-main">
          <section aria-labelledby="bd-a">
            <h2 id="bd-a">About</h2>
            <p>{m.description || 'No description yet.'}</p>
            {m.summary ? <p className="bd-for">For agents: {m.summary}</p> : null}
          </section>
          <section aria-labelledby="bd-h">
            <h2 id="bd-h">What it holds</h2>
            {open ? (
              <>
                {m.documents.length ? (
                  <ul className="lrows">
                    {m.documents.map((d) => (
                      <li key={d.address} className="lr">
                        <a className="lr-main" href={d.href}>
                          <span className="lr-ico">
                            <Icon name="book" size={14} />
                          </span>
                          <span className="lr-name">{d.name}</span>
                          <span className="lr-path hide-s">{d.address}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No documents yet.</p>
                )}
                {m.others.length ? (
                  <ul className="bd-others">
                    {m.others.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                ) : null}
                <p className="bd-for">Each reads live where it lives. A section marked sensitive shows as withheld.</p>
              </>
            ) : (
              <p>Its readers see what it holds. Ask its stewards to read it.</p>
            )}
          </section>
          <Sites m={m} busy={busy} run={run} />
        </div>
        <aside className="bd-side" aria-label="About this bundle">
          <section>
            <h2>Stewards</h2>
            <List xs={m.stewards} />
          </section>
          <section>
            <h2>Audience</h2>
            <List xs={m.audience} />
          </section>
          {m.editions.length ? (
            <section>
              <h2>Editions</h2>
              <ul>
                {m.editions.map((e) => (
                  <li key={e.edition}>
                    <a href={`${archive}?edition=${e.edition}`} download data-full>
                      Edition {e.edition}
                    </a>{' '}
                    <span>
                      {e.day}
                      {e.note ? `: ${e.note}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {m.asked.length ? (
            <section>
              <h2>Asked to read it</h2>
              <ul>
                {m.asked.map((a) => (
                  <li key={a.email}>
                    {a.email}
                    {a.note ? <span>: {a.note}</span> : null}
                  </li>
                ))}
              </ul>
              <p className="bd-for">Add them to its audience to let them in.</p>
            </section>
          ) : null}
        </aside>
      </div>
      {error ? (
        <p className="work-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
