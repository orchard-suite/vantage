/** A kind's rules on its flow page (VAN-3176): each in one sentence, how often it ran, and for a lead, a button that turns on again one the hub stopped. */
import type { FlowRules as Model } from '../../../hub/src/web/flow-page.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';

export function FlowRules({ m }: { readonly m: Model }) {
  const w = useWrite();
  return (
    <section className="fl-kind-rules" id="rules" aria-labelledby="fl-kind-rules-h">
      <h2 id="fl-kind-rules-h">Rules</h2>
      <p className="none">The hub runs these by itself, as plain steps with no AI. Each act shows in the item's activity under the rule's name.</p>
      <WriteError text={w.error} />
      <ul>
        {m.list.map((r) => (
          <li key={r.id}>
            <div>
              <b>{r.name}</b>
              {r.copied ? <span className="pill">From your tracker</span> : null}
              {r.state === 'off' ? <span className="pill">Off</span> : null}
              {r.state === 'stopped' ? <span className="pill bad">Stopped</span> : null}
              <p>{r.says}</p>
              <small>{r.stands}</small>
            </div>
            {r.state === 'stopped' && m.lead ? (
              <button className="btn sm" type="button" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/kinds/${encodeURIComponent(m.address.replace('/', ':'))}/rules/${encodeURIComponent(r.id)}/start`, {})}>
                Turn on again
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
