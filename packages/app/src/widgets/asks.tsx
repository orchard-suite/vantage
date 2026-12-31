/**
 * The asks widget (VAN-5057 point 3): the ask that frees the most leads as
 * one card, answered in place: a question by its own form, an act that
 * needs nothing pressed where it stands. The rest of the queue sits under
 * it, a filter for each lane, each row with its acts and, for a question,
 * its form opened under the row. The lead is snoozed from its first line, so
 * the menu is in reach however long its card is (VAN-3141). Every ask opens
 * in the Inbox, which holds all of them; requests that share one need are
 * one ask here, opened on their one card.
 */
import { useState } from 'react';
import type { Act } from '../../../hub/src/web/desk-stage-model.ts';
import { actBody } from '../../../hub/src/web/desk-stage-model.ts';
import { deskHref, detailOf } from '../../../hub/src/web/desk-model.ts';
import { LANE_WORD } from '../../../hub/src/desk/words.ts';
import { askLane as laneOf, withoutAsks, type AskLane, type TodayAsk, type WidgetData } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useGone, type Gone } from '../lib/gone.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, WhyTokens } from '../views/desk-marks.tsx';
import { ItemQuestion } from '../views/item-question.tsx';
import { SnoozeMenu, snoozedUntil } from '../views/snooze-menu.tsx';
import { Head } from './frame.tsx';

const LANES: readonly AskLane[] = ['approve', 'answer', 'decide', 'do'];

/** What an ask opens, says, and counts: the row's own, or the card of the requests that share its need. */
const faceOf = (a: TodayAsk): { readonly open: string; readonly title: string } => (a.set ? { open: deskHref('needs', a.set.id), title: a.set.need } : { open: deskHref('needs', a.row.id), title: a.row.title });

/** An act Today can press in place: one that needs no words, no values, and nothing only the item's page gives. */
const inPlace = (a: Act): boolean => !a.needsNote && !a.ticks && !a.needs?.inputs.length && !a.needs?.elsewhere.length;

/** The item an ask is about, or how many requests share its need. */
function Keys({ a }: { readonly a: TodayAsk }) {
  return a.set ? <span>{a.set.keys.length} requests, one need</span> : <KeyChip k={a.row.key} {...(a.row.keyHref ? { href: a.row.keyHref } : {})} />;
}

/** An ask's acts that need nothing, pressed in place, and Open. */
function Acts({ a, open, gone, quiet, answer }: { readonly a: TodayAsk; readonly open: string; readonly gone: Gone; readonly quiet?: boolean; readonly answer?: { readonly on: boolean; readonly flip: () => void } }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  const r = a.row;
  const acts = (a.stage?.acts ?? []).filter(inPlace);
  // The ask leaves as it is pressed, and the next takes its place; one that did not go through comes back with why.
  const press = (act: Act): void => {
    setBusy(true);
    gone.hide(r.id);
    send<{ readonly state?: string; readonly message?: string }>(act.method, act.api, actBody(act, '', [], 0))
      .then((j) => {
        if (j?.state === 'failed') throw new Error(j.message || 'It did not go through.');
        say(`${r.key}: ${act.outcome ? act.outcome.after : `${act.label}, done.`}`);
      })
      .catch((e: Error) => {
        gone.show(r.id);
        say(`${r.key}: ${e.message || 'That did not work.'}`);
      })
      .finally(() => {
        setBusy(false);
        void refresh();
      });
  };
  return (
    <div className="ak-acts" role="group" aria-label="Your answer">
      {answer ? (
        <button type="button" className="btn sm" aria-expanded={answer.on} onClick={answer.flip}>
          {answer.on ? 'Close' : 'Answer'}
        </button>
      ) : null}
      {acts.map((act) =>
        act.href ? (
          <a key={act.label} className={`btn sm${act.primary && !quiet ? ' primary' : ''}`} href={act.href} target="_blank" rel="noopener" title={act.result}>
            {act.label}
            <Icon name="out" size={12} />
          </a>
        ) : (
          <button key={act.label} type="button" className={`btn sm${act.primary && !quiet ? ' primary' : ''}`} disabled={busy} title={act.outcome?.before ?? act.result} onClick={() => press(act)}>
            {act.label}
          </button>
        ),
      )}
      <a className={`btn sm${quiet && (acts.length || answer) ? ' ghost' : ''}`} href={open}>
        {acts.length || a.stage?.form === 'question' ? 'Open' : 'Review'}
      </a>
    </div>
  );
}

/** The ask that leads: its lane, why it is next, its title, where it sits, and its answer in place. */
function Next({ a, total, gone }: { readonly a: TodayAsk; readonly total: number; readonly gone: Gone }) {
  const { refresh, say } = useActs();
  const r = a.row;
  const { open, title } = faceOf(a);
  const question = a.stage?.form === 'question' ? a.stage : undefined;
  return (
    <article className={`ak-next dl-${laneOf(a.row)}`} data-row={r.id}>
      <div className="ak-k">
        <i className="ak-dia" />
        <b>{LANE_WORD[laneOf(a.row)]}</b>
        <span>{total > 1 ? `Next of ${total}` : 'The one ask'}</span>
        <WhyTokens w={r.weight} />
        {a.snooze ? <SnoozeMenu items={a.set?.keys ?? [r.key]} choices={a.snooze} onDone={(until) => say(`${a.set ? `${a.set.keys.length} requests` : r.key}: ${snoozedUntil(until)}`)} /> : null}
      </div>
      <h3 className="ak-t">
        <a href={open}>{title}</a>
      </h3>
      <p className="ak-m">
        <Keys a={a} />
        <span>{detailOf(r)}</span>
        {r.started ? <span>{r.started}</span> : null}
        <span>
          waited <Ago at={r.at} />
        </span>
        {question && !(a.stage?.acts ?? []).some(inPlace) ? (
          <a className="ak-open" href={open}>
            Open in the Inbox
            <Icon name="right" size={12} />
          </a>
        ) : null}
      </p>
      {question ? (
        <div className="ak-q">
          <ItemQuestion
            card={question.card}
            onDone={(text) => {
              gone.hide(r.id);
              say(`${r.key}: ${text}`);
              void refresh();
            }}
          />
        </div>
      ) : null}
      {question && !(a.stage?.acts ?? []).some(inPlace) ? null : <Acts a={a} open={open} gone={gone} />}
    </article>
  );
}

/** One ask in the queue: its lane's mark, its title, where it sits, and its acts; a question opens its form under the row. */
function Row({ a, gone }: { readonly a: TodayAsk; readonly gone: Gone }) {
  const { refresh, say } = useActs();
  const [answering, setAnswering] = useState(false);
  const r = a.row;
  const { open, title } = faceOf(a);
  const question = a.stage?.form === 'question' ? a.stage : undefined;
  return (
    <li className={`ak-row dl-${laneOf(a.row)}`} data-row={r.id}>
      <i className="ak-dia" title={LANE_WORD[laneOf(a.row)]} />
      <div className="ak-rb">
        <a className="ak-rt" href={open}>
          {title}
        </a>
        <span className="ak-rm">
          <Keys a={a} />
          {detailOf(r)}
          {r.started ? ` · ${r.started}` : ''}
          <span className="ak-ago">
            {' · '}
            <Ago at={r.at} />
          </span>
        </span>
      </div>
      <Acts a={a} open={open} gone={gone} quiet {...(question ? { answer: { on: answering, flip: () => setAnswering((o) => !o) } } : {})} />
      {question && answering ? (
        <div className="ak-q ak-rq">
          <ItemQuestion
            card={question.card}
            onDone={(text) => {
              gone.hide(r.id);
              say(`${r.key}: ${text}`);
              void refresh();
            }}
          />
        </div>
      ) : null}
    </li>
  );
}

export function AsksWidget({ data: read, size }: { readonly data: WidgetData['asks']; readonly size: WidgetSize }) {
  const [lane, setLane] = useState<AskLane | undefined>();
  // What the reader acted on leaves at once, though the read after the act may still list it.
  const gone = useGone(read.rows.map((a) => a.row));
  const data = withoutAsks(read, gone.ids);
  const [next, ...rest] = data.rows;
  // The rows hold the queue's first asks and each lane's own first asks past them (VAN-5057 point 3).
  const shown = (lane ? rest.filter((a) => laneOf(a.row) === lane) : rest).slice(0, data.shown);
  const more = data.total > 1 + data.shown;
  /** How many the filter holds past the rows listed, which the Inbox lists. */
  const past = (lane ? data.lanes[lane] - (next && laneOf(next.row) === lane ? 1 : 0) : data.total - 1) - shown.length;
  return (
    <section className={`wg wg-asks wg-${size}`} id="asks" aria-label="Clear these first">
      <Head kind="asks" size={size} icon="inbox" count={data.total} more={{ href: deskHref('needs'), text: more ? `All ${data.total} in the Inbox` : 'Inbox' }} />
      {next ? (
        <>
          {/* Keyed by the ask, so the one that takes the lead after a press starts with its own acts, never the last one's busy press. */}
          <Next key={next.row.id} a={next} total={data.total} gone={gone} />
          {rest.length ? (
            <div className="ak-queue">
              <div className="ak-lanes" role="group" aria-label="Show one lane">
                <span className="ak-then">Then</span>
                <button type="button" className="ak-lane" aria-pressed={!lane} onClick={() => setLane(undefined)}>
                  All <b>{data.total - 1}</b>
                </button>
                {LANES.filter((l) => data.lanes[l]).map((l) => (
                  <button key={l} type="button" className={`ak-lane dl-${l}`} aria-pressed={lane === l} onClick={() => setLane(lane === l ? undefined : l)}>
                    <i className="ak-dia" />
                    {LANE_WORD[l]} <b>{data.lanes[l] - (laneOf(next.row) === l ? 1 : 0)}</b>
                  </button>
                ))}
              </div>
              {shown.length ? (
                <>
                  <ul className="ak-list">
                    {shown.map((a) => (
                      <Row key={a.row.id} a={a} gone={gone} />
                    ))}
                  </ul>
                  {past > 0 ? (
                    <a className="ak-past" href={deskHref('needs', undefined, { lane })}>
                      {past} more {lane ? `to ${LANE_WORD[lane].toLowerCase()} ` : ''}in the Inbox
                      <Icon name="right" size={12} />
                    </a>
                  ) : null}
                </>
              ) : (
                <p className="ak-none">
                  None past the one above. <a href={deskHref('needs', undefined, { lane })}>Open {lane ? LANE_WORD[lane] : 'them'} in the Inbox</a>
                </p>
              )}
            </div>
          ) : null}
        </>
      ) : (
        <p className="ak-clear">
          <Icon name="check" size={16} />
          Nothing waits on you.
        </p>
      )}
    </section>
  );
}
