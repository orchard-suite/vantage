/**
 * What code does when it lands on a kind's items (VAN-3170 point 6): it
 * shows beside them while people move them, or it moves them. One setting
 * on the kind's flow page, for the space's leads; anyone else reads it.
 */
import type { ProofSetting } from '../../../hub/src/web/flow-page.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';

const CHOICES = [
  { act: 'shows', title: 'Show it beside the card', text: 'People move the cards. Each card shows how far its code got.' },
  { act: 'moves', title: 'Move the card', text: 'Cards move by themselves as their code lands and ships. Turning this on moves nothing for code that landed before.' },
] as const;

export function ProofSettingSection({ m }: { readonly m: ProofSetting }) {
  const w = useWrite();
  const set = (proof: ProofSetting['act']): void => {
    if (proof !== m.act) void w.run('PUT', `/api/v1/kinds/${encodeURIComponent(m.address.replace('/', ':'))}/proof`, { proof, ...(m.version ? { expectedVersion: m.version } : {}) });
  };
  return (
    <section className="st-sec fl-proof" aria-labelledby="fl-proof">
      <div className="st-h">
        <h2 id="fl-proof">When code lands</h2>
        <p>A commit, a release, or a deployment that names a card is always linked to it. This says what else happens.</p>
      </div>
      <div className="fl-picks" role="radiogroup" aria-labelledby="fl-proof">
        {CHOICES.map((c) => (
          <label key={c.act} className="fl-pick">
            <input type="radio" name="proof" value={c.act} checked={m.act === c.act} disabled={!m.edits || w.busy} onChange={() => set(c.act)} />
            <span>
              <b>{c.title}</b>
              <span>{c.text}</span>
            </span>
          </label>
        ))}
      </div>
      <WriteError text={w.error} />
      {m.reaches.length ? (
        <ul className="fl-rules">
          {m.reaches.map((r) => (
            <li key={r.html} dangerouslySetInnerHTML={{ __html: r.html }} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
