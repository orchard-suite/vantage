/**
 * One of the organization's own cards for Sprout (VAN-5021 point 19): two
 * answers to pick between where it has them, a switch for each fixed line,
 * its words, and, for the rules, one made-up question whose answer changes
 * as they do. It is saved whole, for everyone or for the pilot first.
 */
import { useState } from 'react';
import { ORG_ASK, orgSample } from '../../../../hub/src/cards/org.ts';
import type { Block } from '../../../../hub/src/web/sprout-console/blocks.ts';
import type { Answers } from '../../../../hub/src/cards/fields.ts';
import { SproutFace } from '../../frame/sprout-face.tsx';
import { Switch } from '../../kit/controls.tsx';
import { useDo, useReads } from './do.ts';

export function OrgCardView({ b }: { readonly b: Extract<Block, { kind: 'orgcard' }> }) {
  const { busy, run } = useDo();
  const reads = useReads();
  const [a, setA] = useState<Answers>(b.answers);
  const set = (id: string, v: Answers[string]): void => setA((x) => ({ ...x, [id]: v }));
  const save = (pilot: boolean): void => void run({ method: 'PUT', url: b.url, body: { answers: a, pilot } });
  const { pick } = b.card;
  return (
    <>
      {pick ? (
        <div className="ys-ab" role="group" aria-label="Which answer is better here?">
          {(['a', 'b'] as const).map((side) => (
            <button key={side} type="button" aria-pressed={a[pick.id] === side} disabled={reads} onClick={() => set(pick.id, side)}>
              <b>{side.toUpperCase()}</b>
              <span>{pick[side].says}</span>
            </button>
          ))}
        </div>
      ) : null}
      {b.card.sections.map((s) => {
        const switches = s.fields.some((f) => f.kind === 'switch');
        return (
          <section key={s.id} className="scn-sec" aria-label={s.title ?? b.card.title}>
            {s.title ? (
              <div className="scn-h">
                <h2>{s.title}</h2>
              </div>
            ) : null}
            {s.fields.map((f) =>
              f.kind === 'switch' ? (
                <div key={f.id} className="scn-row">
                  <div>
                    <b>{f.label}</b>
                    <small>"{f.writes}"</small>
                  </div>
                  <Switch on={a[f.id] === true} label={f.label} disabled={reads} onFlip={(on) => set(f.id, on)} />
                </div>
              ) : f.kind === 'text' ? (
                <label key={f.id} className={`scn-field in${switches ? '' : ' first'}`}>
                  {f.label === (s.title ?? b.card.title) ? null : <span>{f.label}</span>}
                  <textarea className="field" aria-label={f.label} rows={f.rows ?? 2} maxLength={4000} placeholder={f.hint} disabled={reads} value={typeof a[f.id] === 'string' ? String(a[f.id]) : ''} onChange={(e) => set(f.id, e.target.value)} />
                </label>
              ) : null,
            )}
          </section>
        );
      })}
      {pick ? (
        <div className="ys-say">
          <small>You ask: "{ORG_ASK}"</small>
          <span>
            <span className="ys-leaf">
              <SproutFace state="resting" size={20} />
            </span>
            <span>{orgSample(a)}</span>
          </span>
        </div>
      ) : null}
      <div className="scn-foot">
        {reads ? null : (
          <>
            {b.pilot ? (
              <button type="button" className="btn primary" disabled={busy} onClick={() => save(true)}>
                Try on the pilot first
              </button>
            ) : null}
            <button type="button" className={`btn${b.pilot ? '' : ' primary'}`} disabled={busy} onClick={() => save(false)}>
              Save for everyone
            </button>
          </>
        )}
        <a className="btn ghost" href={b.back}>
          Back
        </a>
      </div>
    </>
  );
}
