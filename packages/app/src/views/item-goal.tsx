/**
 * A goal on its item page (VAN-3085, VAN-3105), as goal-model.ts lays it
 * out: its progress as one bar in two shades, both parts over time, the
 * fields to measure and attest it, its owner's attestations, its children
 * by share, and what works toward it.
 */
import { Alert } from '../kit/alert.tsx';
import type { FormEvent } from 'react';
import type { GoalModel } from '../../../hub/src/web/goal-model.ts';
import { partsWords, pct, totalOf, type Parts } from '../../../hub/src/tracking/goal-parts.ts';
import { goalStatus, STATUS_WORDS, type PaceMark, type Past } from '../../../hub/src/tracking/goal-pace.ts';
import { CHART_H, CHART_PAD, CHART_W, goalChart } from '../../../hub/src/web/goal-chart.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { LineOfSight } from './item-goal-line.tsx';
import { ConfidenceForm, ConfidenceMark } from './item-goal-confidence.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

/** A goal's pace in words: how much of its own period has passed, and whether it is behind. */
const paceWords = (pace: PaceMark): string => `${pct(pace.at)} of its period gone${pace.behind ? ', behind its pace' : ''}`;

/**
 * One bar in two shades, in its status's color: the attributed part, then
 * the attested part its owner adds, with a tick where its own period's pace
 * stands. A goal at risk has the gap up to its tick hatched; a goal past its
 * target ends in an arrow. Nothing while neither part says anything.
 */
export function ProgressBar({ p, label, pace, past }: { readonly p: Parts; readonly label: string; readonly pace?: PaceMark | undefined; readonly past?: Past | undefined }) {
  const total = totalOf(p);
  if (total === undefined) return <span className="gl-none">Not measured yet</span>;
  const w = (x: number): string => `${(x * 100).toFixed(1)}%`;
  const status = goalStatus(total, pace);
  const shown = pct(past ? past.share : total);
  const words = `${status ? `${STATUS_WORDS[status]}; ` : ''}${partsWords(p)}${pace ? `; ${paceWords(pace)}` : ''}${past ? `; past its target, ${past.words}` : ''}`;
  return (
    <span className={`gl-bar${status ? ` ${status}` : ''}`} role="img" aria-label={`${label}: ${shown}, ${words}`} title={words}>
      <span className="gl-track">
        <span className="gl-fill">
          <i className="gl-a" style={{ width: w(p.attributed ?? 0) }} />
          {p.attested > 0 ? <i className="gl-t" style={{ width: w(p.attested) }} /> : null}
          {status === 'risk' && pace ? <span className="gl-gap" style={{ left: w(total), width: w(pace.at - total) }} /> : null}
        </span>
        {pace ? <span className="gl-pace" style={{ left: w(pace.at) }} /> : null}
        {past ? <span className="gl-past" /> : null}
      </span>
      <b>{shown}</b>
      {status ? <span className="gl-st">{STATUS_WORDS[status]}</span> : null}
    </span>
  );
}

function Chart({ g }: { readonly g: GoalModel }) {
  const c = goalChart(g.history);
  if (!c) return <p className="gl-none">No measure or owner's word yet.</p>;
  return (
    <>
      <p className="gl-parts gl-key" aria-hidden="true">
        <span>
          <i className="gl-a" />
          Attributed
        </span>
        <span>
          <i className="gl-t" />
          On the owner's word
        </span>
      </p>
      <svg className="gl-chart" viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label={c.words}>
      <line className="gl-base" x1={CHART_PAD} x2={c.right} y1={c.floor} y2={c.floor} />
      <line className="gl-target" x1={CHART_PAD} x2={c.right} y1={c.top} y2={c.top} />
      <text className="gl-tick" x={c.right} y={(Number(c.top) - 4).toFixed(1)} textAnchor="end">
        Target
      </text>
      <path className="gl-area-a" d={c.attributed} />
      <path className="gl-area-t" d={c.attested} />
      {c.dots.map((d, i) => (
        <circle key={i} className="gl-dot" cx={d.cx} cy={d.cy} r="3">
          <title>{d.title}</title>
        </circle>
      ))}
      <text className="gl-tick" x={CHART_PAD} y={CHART_H - 8}>
        {c.first}
      </text>
      {c.last ? (
        <text className="gl-tick" x={c.right} y={CHART_H - 8} textAnchor="end">
          {c.last}
        </text>
      ) : null}
      </svg>
    </>
  );
}

/** Measure it now, or attest points: two numbers and a line each, through the goal's own verbs. */
function GoalForm({ api, kind, placeholder }: { readonly api: string; readonly kind: 'measure' | 'attest'; readonly placeholder: string }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const note = String(d.get('note') ?? '').trim();
    const body = kind === 'measure' ? { value: Number(d.get('value')), ...(note ? { note } : {}) } : { points: Number(d.get('points')), note };
    void w.run('POST', `${api}/${kind}`, body).then((ok) => ok && form.reset());
  };
  return kind === 'measure' ? (
    <form className="work-measure gl-form" onSubmit={submit}>
      <label className="sr-only" htmlFor="gl-value">
        Value now
      </label>
      <input className="field" id="gl-value" name="value" type="number" step="any" required placeholder={placeholder} />
      <label className="sr-only" htmlFor="gl-note">
        Why it moved
      </label>
      <input className="field" id="gl-note" name="note" maxLength={4000} placeholder="Why it moved" />
      <button className="btn sm" disabled={w.busy}>
        Measure
      </button>
      <WriteError text={w.error} />
    </form>
  ) : (
    <form className="work-attest gl-form" onSubmit={submit}>
      <label className="sr-only" htmlFor="gl-points">
        Points the owner gives
      </label>
      <input className="field" id="gl-points" name="points" type="number" step="any" min={-100} max={100} required placeholder="Points to add" />
      <label className="sr-only" htmlFor="gl-covers">
        The work it covers
      </label>
      <input className="field" id="gl-covers" name="note" maxLength={4000} required placeholder="The work it covers" />
      <button className="btn sm ghost" disabled={w.busy}>
        Add points
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

const share = (n: number | undefined): string => (n !== undefined ? `${n}%` : 'No share');

export function GoalSection({ g }: { readonly g: GoalModel }) {
  const total = totalOf(g.parts);
  const status = total === undefined ? undefined : goalStatus(total, g.pace);
  return (
    <section className={`item-sec gl${status ? ` ${status}` : ''}`} id="goal" aria-labelledby="w-goal">
      <h2 id="w-goal">
        Goal <GuideMark at="goals#how-work-counts-toward-a-goal" />
      </h2>
      <div className="gl-head">
        <ProgressBar p={g.parts} label={`${g.key} progress`} pace={g.pace} />
        {g.pace ? <span className={g.pace.behind ? 'gl-pacew behind' : 'gl-pacew'}>{`${g.pace.behind ? 'Behind its pace: ' : ''}${pct(g.pace.at)} of its period gone (${g.pace.period})`}</span> : null}
        {g.confidence ? <ConfidenceMark level={g.confidence.level} day={g.confidence.day} /> : null}
      </div>
      {g.confidence ? (
        <p className="gl-sure">
          <span className="gl-basis">{`Its owner said so on ${g.confidence.day}${g.confidence.note ? ':' : '.'}`}</span>
          {g.confidence.note ? ` ${g.confidence.note}` : null}
        </p>
      ) : null}
      {g.attests ? <ConfidenceForm api={g.api} now={g.confidence?.level} /> : null}
      <p className="gl-parts">
        <span>
          <i className="gl-a" />
          Attributed {g.parts.attributed !== undefined ? pct(g.parts.attributed) : <span className="gl-none">nothing yet</span>}, {g.basis}
        </span>
        <span>
          <i className="gl-t" />
          On the owner's word {pct(g.parts.attested)}
        </span>
      </p>
      {g.up.length ? (
        <p className="gl-up">
          Part of{' '}
          {g.up.map((x, i) => (
            <span key={x.key}>
              {i ? '; ' : ''}
              <a className="link" href={x.url}>
                {x.key}
              </a>{' '}
              {x.title}
              {x.share !== undefined ? <span className="gl-basis"> {x.share}% of it</span> : null}
            </span>
          ))}
        </p>
      ) : null}
      {g.line ? <LineOfSight line={g.line} /> : null}
      {g.year ? (
        <p>
          <a className="gl-all" href={g.year.href}>
            All goals for {g.year.year}
          </a>
        </p>
      ) : null}
      {g.tiles ? (
        <div className="gl-tiles">
          {g.tiles.map((t) => (
            <div key={t.label}>
              <small>{t.label}</small>
              <strong>{t.value ?? <span className="gl-none">Not set</span>}</strong>
            </div>
          ))}
        </div>
      ) : null}
      <Chart g={g} />
      {g.measure ? <GoalForm api={g.api} kind="measure" placeholder={g.measure} /> : null}
      {g.attests ? <GoalForm api={g.api} kind="attest" placeholder="Points to add" /> : null}
      {g.source ? <p className="gl-src">{g.source}</p> : null}
      {g.weights ? (
        <Alert tone="warn">{`Weights: ${g.weights}.`}</Alert>
      ) : null}
      {g.category ? (
        <Alert tone="warn">{`${g.category}.`}</Alert>
      ) : null}
      {g.vouched ? (
        <>
          <h3>
            On the owner's word, {g.vouched.points} points <GuideMark at="goals#how-work-counts-toward-a-goal" />
          </h3>
          <ul className="gl-att">
            {g.vouched.rows.map((x, i) => (
              <li key={i}>
                <span className="m">{x.day}</span>
                <b>
                  {x.points > 0 ? '+' : ''}
                  {x.points}
                </b>
                <span className="t">{x.note}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {g.children ? (
        <>
          <h3>Children{g.children.rolled !== undefined ? `, ${pct(g.children.rolled)} by share` : ''}</h3>
          <ul className="gl-kids">
            {g.children.own ? (
              <li>
                <span className="k">Owner</span>
                <span className="t">Its owner's own work</span>
                <span className="m">{share(g.children.own.share)}</span>
                <ProgressBar p={g.children.own.parts} label={`${g.key} owner's own work`} />
              </li>
            ) : null}
            {g.children.rows.map((c) => (
              <li key={c.key}>
                {c.url ? (
                  <a className="k" href={c.url}>
                    {c.key}
                  </a>
                ) : (
                  <span className="k" title="Its title and progress show here; you may not open it">
                    {c.key}
                  </span>
                )}
                <span className="t">{c.title}</span>
                <span className="m">{share(c.share)}</span>
                <ProgressBar p={c.parts} label={c.key} />
              </li>
            ))}
            {g.children.hidden ? <li className="gl-none">{`${g.children.hidden} more in a protected area, counted here and not named`}</li> : null}
          </ul>
        </>
      ) : null}
      {g.toward ? (
        <>
          <h3>Toward it</h3>
          <p className="gl-toward">
            {g.toward.total} {g.toward.total === 1 ? 'item links' : 'items link'} toward it; {g.toward.done} done. <a href="#links">See them</a>
          </p>
        </>
      ) : null}
    </section>
  );
}
