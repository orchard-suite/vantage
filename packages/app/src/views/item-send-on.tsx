/**
 * A request that is not its team's goes on to the space it belongs in
 * (VAN-3155 point 6), from under its reply box: the hub reads its words and
 * proposes a space, the team may pick another, and a reason they write goes
 * with it to everyone who follows it. It is never declined for being in the
 * wrong place.
 */
import { useState, type FormEvent } from 'react';
import type { AskPlace } from '../../../hub/src/tracking/request-door.ts';
import type { Route } from '../../../hub/src/tracking/request-route.ts';
import { deskHref } from '../../../hub/src/web/desk-model.ts';
import { WriteError } from '../kit/controls.tsx';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';

type Found = Route & { readonly places: readonly AskPlace[] };

export function SendOn({ item }: { readonly item: string }) {
  const w = useWrite();
  const { say } = useActs();
  const [found, setFound] = useState<Found>();
  const [to, setTo] = useState('');
  // The hub reads the words when the fold opens, so the page itself never waits for it.
  const look = (): void => {
    if (found || w.busy) return;
    void w.run<Found>('POST', '/api/v1/requests/route', { item }, (a) => {
      setFound(a);
      if (a.pick && a.places.some((x) => x.slug === a.pick?.space)) setTo(a.pick.space);
    });
  };
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const why = String(new FormData(e.currentTarget).get('why') ?? '').trim();
    const name = found?.places.find((x) => x.slug === to)?.name ?? to;
    void w.run<{ key?: string }>('PUT', '/api/v1/items', { item, kind: to, ...(why ? { why } : {}) }, (a) => {
      say(`Sent on to ${name}${a.key ? ` as ${a.key}` : ''}. Everyone who follows it reads why.`);
      navigate(deskHref('needs'));
    });
  };
  return (
    <details className="item-quiet rp-on" onToggle={(e) => e.currentTarget.open && look()}>
      <summary>Not yours to answer? Send it on</summary>
      {found ? (
        <form className="work-move" onSubmit={submit}>
          <label className="sr-only" htmlFor="on-to">
            The space it belongs in
          </label>
          <select className="field" id="on-to" required value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Pick a space</option>
            {found.places.map((x) => (
              <option key={x.slug} value={x.slug}>
                {x.name}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="on-why">
            Why, for everyone who follows it
          </label>
          <input className="field" id="on-why" name="why" maxLength={2000} placeholder="Why, for everyone who follows it" />
          <button className="btn sm primary" disabled={w.busy}>
            Send it on
          </button>
          <span className="f-hint">{found.pick && found.places.some((x) => x.slug === found.pick?.space) ? found.pick.why : 'It keeps its words, its askers, and its history.'}</span>
        </form>
      ) : null}
      <WriteError text={w.error} />
    </details>
  );
}
