/**
 * What agents may spend building in a space, in its settings: each limit
 * with a meter of what was used of it. An admin changes it here; the
 * space's owner sees it. A limit that is reached says so in one line at
 * the top of the page, and its act goes to the box that raises it.
 */
import { useState } from 'react';
import { Alert } from '../kit/alert.tsx';
import { Row, Sec, useCall } from '../kit/settings.tsx';
import { Usd, usdOf, usdText } from '../kit/usd.tsx';
import type { BuilderLimit,BuilderLimitsModel } from '../../../hub/src/web/builder-limits.ts';

const boxId = (span: BuilderLimit['span']): string => `sb-${span}`;

/** The one line a space at its limit shows. */
export function LimitReached({ b }: { readonly b: BuilderLimitsModel }) {
  const full = b.full;
  if (!full) return null;
  const raise = (): void => {
    const box = document.getElementById(boxId(full.span));
    box?.scrollIntoView({ block: 'center' });
    box?.focus();
  };
  return (
    <Alert
      tone="warn"
      {...(b.edit
        ? {
            act: (
              <button className="btn sm" type="button" onClick={raise}>
                Raise it
              </button>
            ),
          }
        : {})}
    >
      {full.line}
    </Alert>
  );
}

function Limit({ slug, l, edit }: { readonly slug: string; readonly l: BuilderLimit; readonly edit: boolean }) {
  const [v, setV] = useState(usdText(l.own));
  const { busy, call } = useCall();
  const id = boxId(l.span);
  return (
    <div className="st-row">
      <div className="st-lab">
        <b>{edit ? <label htmlFor={id}>{l.label}</label> : l.label}</b>
        {l.pct !== undefined ? (
          <span className={`st-meter${l.pct >= 100 ? ' full' : ''}`} aria-hidden="true">
            <i style={{ width: `${l.pct}%` }} />
          </span>
        ) : null}
        <small>{l.line}</small>
      </div>
      {edit ? (
        <form
          className="st-ctl"
          onSubmit={(e) => {
            e.preventDefault();
            const amount = usdOf(v);
            if (amount !== undefined) void call('PUT', '/api/v1/admin/limits', { spaces: [{ space: slug, [l.span]: amount }] });
          }}
        >
          <Usd id={id} value={v} set={setV} none={l.usual} />
          {usdOf(v) !== l.own ? (
            <button className="btn sm primary" type="submit" disabled={busy}>
              Save
            </button>
          ) : null}
        </form>
      ) : (
        <div className="st-ctl">
          <span className="sb-num">{l.amount}</span>
        </div>
      )}
    </div>
  );
}

export function BuildersSec({ slug, b }: { readonly slug: string; readonly b: BuilderLimitsModel }) {
  return (
    <Sec id="sp-builders" title="Builder limits" lead="What agents may spend building in this space, on any computer. Sprout chats count on each person instead.">
      {b.limits.map((l) => (
        <Limit key={`${l.span}-${l.own ?? ''}`} slug={slug} l={l} edit={b.edit} />
      ))}
      <Row label="At a limit" small="No new builder starts. One at work finishes its step and waits. It goes on by itself when the limit resets, or when an admin raises it." />
    </Sec>
  );
}
