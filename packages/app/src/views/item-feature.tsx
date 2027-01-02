/**
 * The rail's Feature fact (VAN-3211, ORC-1030): where a piece of work sits
 * in the product, as Domain › Feature, each name a link to the catalog,
 * read live there. A reader who may change it picks from its space's
 * program's features, found by words, and the page writes the item's
 * feature and domain labels with the one item write.
 */
import { useEffect, useState } from 'react';
import { WebLink } from '../kit/web-link.tsx';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { get } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { Fact } from './item-lead.tsx';

interface Pickable {
  readonly key: string;
  readonly title: string;
  readonly status?: string;
  readonly domain?: { readonly key: string; readonly title: string };
}

interface Offer {
  readonly domains: readonly { readonly key: string; readonly title: string }[];
  readonly features: readonly Pickable[];
  readonly more?: number;
  readonly says?: string;
}

const Named = ({ text, href }: { readonly text: string; readonly href?: string | undefined }) =>
  href ? (
    <WebLink href={href}>
      {text}
    </WebLink>
  ) : (
    <span>{text}</span>
  );

/** What it names now, as Domain › Feature, one line each. */
function Sited({ place }: { readonly place: NonNullable<ItemModel['place']> }) {
  const s = place.sited;
  if (!s) return <span className="none">No feature yet</span>;
  return (
    <span className="it-sited">
      {s.features.map((f) => (
        <span key={f.key}>
          {f.domain ? (
            <>
              <Named text={f.domain.title} href={f.domain.href} /> ›{' '}
            </>
          ) : null}
          <Named text={f.title} href={f.href} />
        </span>
      ))}
      {!s.features.length && s.domain ? (
        <span>
          <Named text={s.domain.title} href={s.domain.href} /> › <span className="none">no feature yet</span>
        </span>
      ) : null}
    </span>
  );
}

/** The picker: the program's features that hold the words, each one a toggle; a domain alone while no feature fits. */
export function Picker({ item, place, close }: { readonly item: string; readonly place: NonNullable<ItemModel['place']>; readonly close: () => void }) {
  const w = useWrite();
  const [q, setQ] = useState('');
  const [offer, setOffer] = useState<Offer | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => void get<Offer>(`/api/v1/items/${encodeURIComponent(item)}/features?q=${encodeURIComponent(q)}`, ac.signal).then(setOffer, () => undefined), 200);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [item, q]);
  const named = new Set(place.sited?.features.map((f) => f.key) ?? []);
  const put = (labels: Record<string, string | null>): void => void w.run('PUT', '/api/v1/items', { item, labels }).then((ok) => ok && close());
  const toggle = (key: string): void => {
    const next = named.has(key) ? [...named].filter((k) => k !== key) : [...named, key];
    put({ feature: next.join(',') || null, domain: null });
  };
  return (
    <div className="work-move it-note it-pick-feature">
      <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a feature" aria-label="Find a feature by its name" autoFocus />
      {offer?.says ? <p className="none">{offer.says}</p> : null}
      <ul className="it-pick-list" aria-label="Features">
        {(offer?.features ?? []).map((f) => (
          <li key={f.key}>
            <button type="button" className="it-fact-btn" aria-pressed={named.has(f.key)} disabled={w.busy} onClick={() => toggle(f.key)}>
              <Icon name={named.has(f.key) ? 'check' : 'plus'} size={12} />
              {f.domain ? <span className="none">{f.domain.title} ›</span> : null}
              {f.title}
            </button>
          </li>
        ))}
        {offer?.more ? <li className="none">{offer.more} more; more words narrow them.</li> : null}
      </ul>
      {offer?.domains.length ? (
        <p className="it-pick-dom">
          <span className="none">No feature fits? Name its domain:</span>
          {offer.domains.map((d) => (
            <button key={d.key} type="button" className="btn sm ghost" aria-pressed={place.sited?.domain?.key === d.key && !named.size} disabled={w.busy} onClick={() => put({ feature: null, domain: d.key })}>
              {d.title}
            </button>
          ))}
        </p>
      ) : null}
      <span className="it-pick-acts">
        {place.sited ? (
          <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => put({ feature: null, domain: null })}>
            Clear
          </button>
        ) : null}
        <button type="button" className="btn sm ghost" onClick={close}>
          Done
        </button>
      </span>
      <WriteError text={w.error} />
    </div>
  );
}

/** Where it sits in the product, and for a reader who may, the picker that changes it. */
export function FeatureFact({ m }: { readonly m: ItemModel }) {
  const [open, setOpen] = useState(false);
  const place = m.place;
  if (!place) return null;
  return (
    <Fact label="Feature">
      {place.edit ? (
        <button type="button" className={place.sited ? 'it-fact-btn' : 'it-fact-btn none'} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="target" size={13} />
          {place.sited ? 'Change' : 'Name its feature'}
        </button>
      ) : null}
      {place.sited || !place.edit ? <Sited place={place} /> : null}
      {open ? <Picker item={m.key} place={place} close={() => setOpen(false)} /> : null}
    </Fact>
  );
}
