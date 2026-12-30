/**
 * Restricted areas in the Control room (VAN-2039), a Platform admin's
 * alone: the list the Spaces room and a space's page show, and one area's
 * page. Open takes the admin into the area, read only, for the rest of
 * their session. A restricted twin space's page folds it into a space as
 * an area: the admin previews the fold, then applies it.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { AreaLine, FoldOffer } from '../../../hub/src/web/admin-areas.ts';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { useActs } from '../lib/acts.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { CallForm } from '../kit/settings.tsx';
import { Icon } from '../kit/icon.tsx';
import { AdmSec } from '../kit/admin.tsx';

const Open = ({ href }: { readonly href: string }) => (
  <a className="btn sm primary" href={href} data-full>
    Open
  </a>
);

/** The areas, one line each: where it sits (left out on its own space's page), its steward, who it clears, what it holds, and Open. */
export function AreaList({ rows, inSpace }: { readonly rows: readonly AreaLine[]; readonly inSpace?: boolean }) {
  if (!rows.length) return <p className="none-line">None.</p>;
  return (
    <div className="a-table">
      <div className="a-head ar-cols" aria-hidden="true">
        <span>Area</span>
        <span>Steward</span>
        <span>Cleared</span>
        <span>Holds</span>
        <span>Changed</span>
        <span />
      </div>
      <ul className="a-rows">
        {rows.map((a) => (
          <li key={a.slug} className="a-row ar-cols">
            <span className="l-name">
              <b>
                <Icon name="lock" size={14} />{' '}
                <a className="link" href={a.href}>
                  {a.name}
                </a>
              </b>
              {inSpace ? null : <span className="l-sub">{a.of.href ? <a className="link" href={a.of.href}>{a.of.label}</a> : a.of.label}</span>}
            </span>
            <span className="l-sub">{a.steward ?? 'Its person'}</span>
            <span className="a-num">{a.cleared}</span>
            <span className="a-num">
              {a.holds}
              <span className="l-sub">{a.bytes}</span>
            </span>
            <span className="l-when">{a.changed}</span>
            <Open href={a.open} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The section the Spaces room and a space's page draw, when the hub sent areas: only to a Platform admin. */
export function AreasSection({ rows, of }: { readonly rows: readonly AreaLine[] | undefined; readonly of?: string }) {
  if (!rows) return null;
  if (of && !rows.length) return null;
  return (
    <AdmSec id="s-areas" title={of ? 'Areas' : 'Restricted areas'} count={rows.length} note={of ? `Being in ${of} clears nobody for these. Only Platform admins see this.` : "Every area that protects, in every space, and every person's own. Only Platform admins see this. Open one to read it."}>
      <AreaList rows={rows} inSpace={Boolean(of)} />
    </AdmSec>
  );
}

export function AdminArea({ view: m }: { readonly view: ViewOf<'admin-area'> }) {
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'icon', icon: 'lock' }}
        title={m.name}
        sub={[m.of.href ? <a key="of" className="link" href={m.of.href}>{m.of.label}</a> : m.of.label, m.holds, m.bytes, m.steward ? `Steward ${m.steward}` : null]}
        actions={<Open href={m.open} />}
      />
      <AdmSec id="s-cleared" title="Cleared" count={m.people.length} note={m.set ? 'Being in the space clears nobody: only these read it.' : 'A person’s own area opens to its person alone.'}>
        {m.people.length ? (
          <div className="a-table">
            <ul className="a-rows">
              {m.people.map((x) => (
                <li key={x.who} className="a-row m-cols">
                  <span className="l-name">
                    <b>{x.who}</b>
                  </span>
                  <span>{x.role === 'author' ? 'Author' : 'Viewer'}</span>
                  <span className="l-sub">{x.steward ? 'Steward' : ''}</span>
                  <span />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="none-line">Nobody is cleared.</p>
        )}
      </AdmSec>
      {m.set ? (
        <AdmSec id="s-set" title="Change">
          <CallForm method="PUT" url={m.set} button="Clear" body={(f) => ({ members: [{ who: String(f.get('who') ?? '').trim(), role: f.get('role') === 'author' ? 'author' : 'viewer' }] })}>
            <label htmlFor="ar-who">Clear someone</label>
            <input className="field" id="ar-who" name="who" type="text" placeholder="user@example.com or team:legal" required />
            <select className="field" name="role" defaultValue="viewer" aria-label="Role">
              <option value="viewer">Viewer</option>
              <option value="author">Author</option>
            </select>
          </CallForm>
          <CallForm method="PUT" url={m.set} button="Make steward" body={(f) => ({ steward: String(f.get('steward') ?? '').trim() })}>
            <label htmlFor="ar-steward">Steward</label>
            <input className="field" id="ar-steward" name="steward" type="email" placeholder="user@example.com" defaultValue={m.stewardEmail ?? ''} required />
          </CallForm>
        </AdmSec>
      ) : null}
    </div>
  );
}

/** Folds a restricted twin space into a space as an area: Preview says what it would do, and only the fold it previewed applies. */
export function FoldSection({ offer, slug }: { readonly offer: FoldOffer | undefined; readonly slug: string }) {
  const { say } = useActs();
  const [into, setInto] = useState(offer?.pick ?? '');
  const [area, setArea] = useState(offer?.areas.includes('Security') ? 'Security' : (offer?.areas[0] ?? ''));
  const [seen, setSeen] = useState<{ readonly key: string; readonly lines: readonly string[] }>();
  const [busy, setBusy] = useState(false);
  if (!offer) return null;
  const key = `${into}|${area}`;
  const go = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const { message } = await send<{ message: string }>('POST', offer.url, { into, area, dryRun });
      if (dryRun) setSeen({ key, lines: message.split('\n') });
      else navigate(`/admin/a/${encodeURIComponent(slug)}`);
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AdmSec id="s-fold" title="Fold into a space" note="This space keeps what another space protects. Folded in, it becomes that space's area at the same address: every key and link keeps working. People cleared by hand still read it. A team that read it through the organization tree does not.">
      <div className="st-ctl">
        <select className="field" aria-label="Space" value={into} onChange={(e) => setInto(e.target.value)}>
          <option value="">Pick a space</option>
          {offer.into.map((w) => (
            <option key={w.slug} value={w.slug}>
              {w.name}
            </option>
          ))}
        </select>
        <select className="field" aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)}>
          {offer.areas.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button className="btn" type="button" disabled={busy || !into || !area} onClick={() => void go(true)}>
          Preview
        </button>
        <button className="btn primary" type="button" disabled={busy || seen?.key !== key} onClick={() => void go(false)}>
          Fold
        </button>
      </div>
      {seen?.key === key ? (
        <div>
          {seen.lines.map((l) => (
            <p key={l} className="st-note st-pad">
              {l}
            </p>
          ))}
        </div>
      ) : null}
    </AdmSec>
  );
}
