/**
 * The call that runs, in front of its card (ORC-0085): its time large
 * against what the clock races, Stop, a bar against the agent's limit with
 * the product's own limit marked and the time past it hatched, how long is
 * left in words, the newest step, and its query and steps behind a fold.
 */
import { clock, leftWords, num, raceOf, type CallView } from './tool-card.ts';
import { CallGlyph, HowFold } from './tool-card-parts.tsx';
import { useAgentName } from '../state/agent-name.ts';

const share = (n: number, of: number): string => `${Math.min(100, Math.max(0, (n / of) * 100))}%`;

/** The bar: a count against its total, or time against the agent's limit with the product's limit as a tick. */
function Bar({ v }: { readonly v: CallView }) {
  if (v.progress) {
    const { progress, total } = v.progress;
    return (
      <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={progress} aria-label={`${num(progress)} of ${num(total)}`}>
        <div className="tc-bw">
          <div className="tc-trk">
            <div className="tc-fill" style={{ width: share(progress, total) }} />
          </div>
        </div>
        <div className="tc-axis">
          <span style={{ left: 0 }}>0</span>
          <span style={{ right: 0 }}>{num(total)}</span>
        </div>
      </div>
    );
  }
  const cap = v.card.cap;
  if (!cap) return null;
  const limit = v.card.limit && v.card.limit < cap ? v.card.limit : undefined;
  const late = limit !== undefined && v.ms > limit;
  return (
    <div role="timer" aria-label={`Running ${clock(v.ms)} of a ${clock(cap)} limit`}>
      <div className="tc-bw">
        <div className="tc-trk">
          {limit ? <div className="tc-past" style={{ left: share(limit, cap) }} /> : null}
          <div className={late ? 'tc-fill tc-late' : 'tc-fill'} style={{ width: share(v.ms, cap), ...(late ? { ['--cut' as string]: `${(limit / v.ms) * 100}%` } : {}) }} />
        </div>
        {limit ? <div className="tc-tick" style={{ left: share(limit, cap) }} /> : null}
      </div>
      <div className="tc-axis">
        <span style={{ left: 0 }}>0:00</span>
        {limit ? (
          <span className="tc-lim" style={{ left: share(limit, cap) }}>
            {clock(limit)}
          </span>
        ) : null}
        <span style={{ right: 0 }}>{clock(cap)}</span>
      </div>
    </div>
  );
}

/** How long is left, in words. */
function Left({ v }: { readonly v: CallView }) {
  const w = leftWords(v, useAgentName());
  if (!w.lead && !w.strong && !w.tail && !w.warn) return null;
  return (
    <div className="tc-left">
      {w.warn ? <span className="tc-warn">{w.warn}</span> : null}
      {w.lead}
      {w.strong ? <b>{w.strong}</b> : null}
      {w.tail}
    </div>
  );
}

/** The running call. `lone` when it is the card's only call, so the card's header already says what it asks. */
export function Now({ v, lone, onStop }: { readonly v: CallView; readonly lone: boolean; readonly onStop: (() => void) | null }) {
  const race = raceOf(v);
  const last = v.steps.at(-1);
  return (
    <div className={lone ? 'tc-now tc-alone' : 'tc-now'}>
      {lone ? null : (
        <div className="tc-nq">
          <CallGlyph v={v} />
          <span>{v.card.title ?? v.card.label}</span>
        </div>
      )}
      <div className="tc-nb">
        <div className="tc-nc">
          {v.progress ? (
            <>
              <span className="tc-big">{num(v.progress.progress)}</span>
              <span className="tc-of">of {num(v.progress.total)}</span>
            </>
          ) : (
            <>
              <span className="tc-big">{clock(v.ms)}</span>
              {race ? <span className="tc-of">of {clock(race)}</span> : null}
            </>
          )}
          <span className="tc-spring" />
          {v.state === 'running' ? (
            <button type="button" className="tc-stop" disabled={!onStop} onClick={() => onStop?.()}>
              <i aria-hidden />
              Stop
            </button>
          ) : (
            <span className="tc-stopping">Stopping…</span>
          )}
        </div>
        <Bar v={v} />
        <Left v={v} />
        {last ? (
          <div className="tc-newest">
            <i className={last.tone === 'warn' ? 'warn' : undefined} aria-hidden />
            <span>{last.message}</span>
          </div>
        ) : null}
        <div>
          <HowFold v={v} />
        </div>
      </div>
    </div>
  );
}
